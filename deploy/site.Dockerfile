# The landing page: Caddy with the site's files baked in, so each deploy that changes them builds a
# new image and replaces the container (a bind mount would keep pointing at the old checkout).
FROM caddy:2
COPY deploy/site.Caddyfile /etc/caddy/Caddyfile
COPY apps/web/public /srv/site
# The commit this image was built from: HEAD, or the branch it points at.
COPY .git/HEAD /tmp/git/HEAD
COPY .git/refs /tmp/git/refs
RUN ref=$(sed -n 's/^ref: //p' /tmp/git/HEAD); \
  if [ -n "$ref" ]; then cat "/tmp/git/$ref" 2>/dev/null; else cat /tmp/git/HEAD; fi | head -c 40 > /tmp/commit; \
  [ -s /tmp/commit ] || echo unknown > /tmp/commit
RUN mv /tmp/commit /srv/site/version.txt && rm -rf /tmp/git
