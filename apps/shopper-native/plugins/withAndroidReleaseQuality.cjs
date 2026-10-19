const {
  withAndroidManifest,
  withAppBuildGradle,
  withGradleProperties,
} = require('@expo/config-plugins');

const MLKIT_SCANNER_ACTIVITY = 'com.google.mlkit.vision.codescanner.internal.GmsBarcodeScanningDelegateActivity';

function allowLargeScreenRotation(manifest) {
  manifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
  const application = manifest.manifest.application[0];
  const activities = application.activity ?? (application.activity = []);
  const main = activities.find((item) => item.$['android:name'] === '.MainActivity');
  if (main) {
    delete main.$['android:screenOrientation'];
    main.$['android:resizeableActivity'] = 'true';
  }

  // ML Kit declares PORTRAIT in its lower-priority library manifest. The
  // merger marker removes only that attribute, retaining the scanner itself.
  let scanner = activities.find((item) => item.$['android:name'] === MLKIT_SCANNER_ACTIVITY);
  if (!scanner) {
    scanner = { $: { 'android:name': MLKIT_SCANNER_ACTIVITY } };
    activities.push(scanner);
  }
  delete scanner.$['android:screenOrientation'];
  const removed = new Set((scanner.$['tools:remove'] ?? '').split(',').map((value) => value.trim()).filter(Boolean));
  removed.add('android:screenOrientation');
  scanner.$['tools:remove'] = [...removed].join(',');
  return manifest;
}

function enableOptimizingR8(gradle) {
  if (gradle.includes('proguard-android-optimize.txt')) return gradle;
  const legacy = /getDefaultProguardFile\(["']proguard-android\.txt["']\)/;
  if (!legacy.test(gradle)) {
    throw new Error('Android release template changed: review the default R8 rules before building.');
  }
  return gradle.replace(legacy, 'getDefaultProguardFile("proguard-android-optimize.txt")');
}

function enableOptimizedResourceShrinking(properties) {
  const key = 'android.r8.optimizedResourceShrinking';
  const item = properties.find((property) => property.type === 'property' && property.key === key);
  if (item) item.value = 'true';
  else properties.push({ type: 'property', key, value: 'true' });
  return properties;
}

function withAndroidReleaseQuality(config) {
  config = withAndroidManifest(config, (mod) => {
    mod.modResults = allowLargeScreenRotation(mod.modResults);
    return mod;
  });
  config = withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = enableOptimizingR8(mod.modResults.contents);
    return mod;
  });
  return withGradleProperties(config, (mod) => {
    mod.modResults = enableOptimizedResourceShrinking(mod.modResults);
    return mod;
  });
}

module.exports = withAndroidReleaseQuality;
module.exports.__test = { allowLargeScreenRotation, enableOptimizingR8, enableOptimizedResourceShrinking };
