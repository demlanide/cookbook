Pod::Spec.new do |s|
  s.name           = 'AppleIap'
  s.version        = '1.0.0'
  s.summary        = 'Premium through StoreKit 2'
  s.author         = 'Dinner Shelf'
  s.homepage       = 'https://dinnershelf.com'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'StoreKit'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files   = '**/*.{h,m,mm,swift}'
end
