const assert = require('node:assert/strict');
const { test } = require('node:test');
const { __test: quality } = require('../plugins/withAndroidReleaseQuality.cjs');

test('only MainActivity and ML Kit scanner lose portrait restrictions', () => {
  const manifest = {
    manifest: {
      $: {},
      application: [{
        activity: [
          { $: { 'android:name': '.MainActivity', 'android:screenOrientation': 'portrait' } },
          { $: { 'android:name': 'com.example.OtherActivity', 'android:screenOrientation': 'portrait' } },
        ],
      }],
    },
  };
  quality.allowLargeScreenRotation(manifest);
  quality.allowLargeScreenRotation(manifest);
  const activities = manifest.manifest.application[0].activity;
  assert.equal(activities[0].$['android:screenOrientation'], undefined);
  assert.equal(activities[0].$['android:resizeableActivity'], 'true');
  assert.equal(activities[1].$['android:screenOrientation'], 'portrait');
  const scanner = activities.filter((item) => item.$['android:name'].includes('GmsBarcodeScanningDelegateActivity'));
  assert.equal(scanner.length, 1);
  assert.equal(scanner[0].$['tools:remove'], 'android:screenOrientation');
});

test('R8 uses optimizing rules and shrinks resources without duplicate properties', () => {
  const input = 'proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"';
  const optimized = quality.enableOptimizingR8(input);
  assert.match(optimized, /proguard-android-optimize\.txt/);
  assert.equal(quality.enableOptimizingR8(optimized), optimized);
  const properties = [];
  quality.enableOptimizedResourceShrinking(properties);
  quality.enableOptimizedResourceShrinking(properties);
  assert.deepEqual(properties, [{ type: 'property', key: 'android.r8.optimizedResourceShrinking', value: 'true' }]);
});
