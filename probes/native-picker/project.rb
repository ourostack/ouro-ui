require "xcodeproj"

project = Xcodeproj::Project.new("PickerProof.xcodeproj")
host = project.new_target(:application, "PickerProofHost", :ios, "16.0")
tests = project.new_target(:ui_test_bundle, "PickerProof", :ios, "16.0")
tests.add_dependency(host)

{
  host => ["probes/native-picker/Host.swift", "bot.ouro.PickerProofHost"],
  tests => ["probes/native-picker/PickerProof.swift", "bot.ouro.PickerProofTests"],
}.each do |target, (source, identifier)|
  file = project.main_group.new_file(source)
  target.source_build_phase.add_file_reference(file)
  target.build_configurations.each do |config|
    config.build_settings["PRODUCT_BUNDLE_IDENTIFIER"] = identifier
    config.build_settings["GENERATE_INFOPLIST_FILE"] = "YES"
    config.build_settings["SWIFT_VERSION"] = "5.0"
    config.build_settings["TARGETED_DEVICE_FAMILY"] = "1"
  end
end
tests.build_configurations.each { |config| config.build_settings["TEST_TARGET_NAME"] = host.name }
project.save

scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(host)
scheme.add_test_target(tests)
scheme.set_launch_target(host)
scheme.save_as("PickerProof.xcodeproj", "PickerProof", true)
