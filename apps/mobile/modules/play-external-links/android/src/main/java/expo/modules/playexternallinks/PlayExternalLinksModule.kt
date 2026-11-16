package expo.modules.playexternallinks

import android.net.Uri
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClient.BillingProgram
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingProgramReportingDetailsParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.LaunchExternalLinkParams
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Google Play's external content links program (US): before sending someone to the web to buy
 * Premium, the app checks they're eligible, gets a token Google uses to match the later purchase
 * report, and lets Google show its notice. Results are Play's BillingResponseCode numbers.
 */
class PlayExternalLinksModule : Module() {
  private var client: BillingClient? = null

  override fun definition() = ModuleDefinition {
    Name("PlayExternalLinks")

    /** Whether this person may be linked out (US, app enrolled): Play's response code. */
    AsyncFunction("availability") { promise: Promise ->
      connect { billing, connected ->
        if (billing == null || connected.responseCode != BillingResponseCode.OK) {
          promise.resolve(connected.responseCode)
          return@connect
        }
        billing.isBillingProgramAvailableAsync(BillingProgram.EXTERNAL_CONTENT_LINK) { available, _ ->
          promise.resolve(available.responseCode)
        }
      }
    }

    /** Eligibility plus a fresh external transaction token: { code, token? }. Never cached. */
    AsyncFunction("prepare") { promise: Promise ->
      connect { billing, connected ->
        if (billing == null || connected.responseCode != BillingResponseCode.OK) {
          promise.resolve(mapOf("code" to connected.responseCode))
          return@connect
        }
        billing.isBillingProgramAvailableAsync(BillingProgram.EXTERNAL_CONTENT_LINK) { available, _ ->
          if (available.responseCode != BillingResponseCode.OK) {
            promise.resolve(mapOf("code" to available.responseCode))
            return@isBillingProgramAvailableAsync
          }
          val params = BillingProgramReportingDetailsParams.newBuilder()
            .setBillingProgram(BillingProgram.EXTERNAL_CONTENT_LINK)
            .build()
          billing.createBillingProgramReportingDetailsAsync(params) { result, details ->
            val token = details?.externalTransactionToken
            if (result.responseCode != BillingResponseCode.OK || token == null) {
              promise.resolve(mapOf("code" to result.responseCode))
            } else {
              promise.resolve(mapOf("code" to BillingResponseCode.OK, "token" to token))
            }
          }
        }
      }
    }

    /** Google's notice before leaving the app. OK means the app may now open the link itself. */
    AsyncFunction("launch") { url: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(BillingResponseCode.ERROR)
        return@AsyncFunction
      }
      connect { billing, connected ->
        if (billing == null || connected.responseCode != BillingResponseCode.OK) {
          promise.resolve(connected.responseCode)
          return@connect
        }
        val params = LaunchExternalLinkParams.newBuilder()
          .setBillingProgram(BillingProgram.EXTERNAL_CONTENT_LINK)
          .setLinkUri(Uri.parse(url))
          .setLinkType(LaunchExternalLinkParams.LinkType.LINK_TO_DIGITAL_CONTENT_OFFER)
          .setLaunchMode(LaunchExternalLinkParams.LaunchMode.CALLER_WILL_LAUNCH_LINK)
          .build()
        billing.launchExternalLink(activity, params) { result -> promise.resolve(result.responseCode) }
      }
    }

    OnDestroy {
      client?.endConnection()
      client = null
    }
  }

  /** One connection to Play, made on first use and reused while it stays up. */
  private fun connect(then: (BillingClient?, BillingResult) -> Unit) {
    val existing = client
    if (existing != null && existing.isReady) {
      then(existing, BillingResult.newBuilder().setResponseCode(BillingResponseCode.OK).build())
      return
    }
    val context = appContext.reactContext
    if (context == null) {
      then(null, BillingResult.newBuilder().setResponseCode(BillingResponseCode.ERROR).build())
      return
    }
    val billing = existing ?: BillingClient.newBuilder(context)
      .enableBillingProgram(BillingProgram.EXTERNAL_CONTENT_LINK)
      .build()
      .also { client = it }
    var answered = false
    billing.startConnection(object : BillingClientStateListener {
      override fun onBillingSetupFinished(result: BillingResult) {
        if (answered) return
        answered = true
        then(billing, result)
      }

      override fun onBillingServiceDisconnected() {
        if (answered) return
        answered = true
        then(billing, BillingResult.newBuilder().setResponseCode(BillingResponseCode.SERVICE_DISCONNECTED).build())
      }
    })
  }
}
