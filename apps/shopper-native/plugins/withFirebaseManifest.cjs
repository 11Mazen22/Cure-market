const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withFirebaseManifest(config) {
  return withAndroidManifest(config, async config => {
    const androidManifest = config.modResults;
    const application = androidManifest.manifest.application[0];

    // Ensure xmlns:tools is present
    androidManifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';

    // expo-notifications supplies the app's concrete Firebase defaults while
    // @react-native-firebase/messaging also declares the same metadata keys
    // with empty placeholder values. Tell Android's manifest merger that the
    // app values intentionally win for the specific conflicting attributes.
    const replacements = {
      'com.google.firebase.messaging.default_notification_color': 'android:resource',
      'com.google.firebase.messaging.default_notification_channel_id': 'android:value',
    };

    if (application['meta-data']) {
      for (const metaData of application['meta-data']) {
        const replacement = replacements[metaData.$['android:name']];
        if (replacement) {
          metaData.$['tools:replace'] = replacement;
        }
      }
    }

    return config;
  });
};
