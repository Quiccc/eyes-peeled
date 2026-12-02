// Signs local release builds (APK/AAB) with the Play upload key, so they can be uploaded to Play Console.
// The key and its passwords never live in the repo: they come from Gradle properties, usually
// ~/.gradle/gradle.properties:
//   EYESPEELED_UPLOAD_STORE_FILE, EYESPEELED_UPLOAD_STORE_PASSWORD,
//   EYESPEELED_UPLOAD_KEY_ALIAS, EYESPEELED_UPLOAD_KEY_PASSWORD
// Without them a local release build fails instead of quietly using the public debug key
// (security-report.md F27). EAS builds (EAS_BUILD set) sign with EAS's own credentials, so they're let through.
const { withAppBuildGradle } = require('expo/config-plugins');

const UPLOAD_CONFIG = `
        upload {
            if (project.hasProperty('EYESPEELED_UPLOAD_STORE_FILE')) {
                storeFile file(EYESPEELED_UPLOAD_STORE_FILE)
                storePassword EYESPEELED_UPLOAD_STORE_PASSWORD
                keyAlias EYESPEELED_UPLOAD_KEY_ALIAS
                keyPassword EYESPEELED_UPLOAD_KEY_PASSWORD
            }
        }`;

const RELEASE_SIGNING =
  "signingConfig project.hasProperty('EYESPEELED_UPLOAD_STORE_FILE') ? signingConfigs.upload : signingConfigs.debug";

// Checked once Gradle knows which tasks run, so debug builds and IDE syncs never need the key.
const RELEASE_GUARD = `
// with-upload-signing: never sign a local release build with the debug key.
gradle.taskGraph.whenReady { graph ->
    def release = graph.allTasks.any { it.project == project && it.name ==~ /(?i).*release.*/ && (it.name.startsWith('assemble') || it.name.startsWith('bundle') || it.name.startsWith('package')) }
    if (release && !project.hasProperty('EYESPEELED_UPLOAD_STORE_FILE') && !System.getenv('EAS_BUILD')) {
        throw new GradleException('Release builds need the upload key: set EYESPEELED_UPLOAD_STORE_FILE and the other EYESPEELED_UPLOAD_* properties in ~/.gradle/gradle.properties (see plugins/with-upload-signing.js).')
    }
}
`;

module.exports = function withUploadSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    let gradle = mod.modResults.contents;
    if (!gradle.includes('EYESPEELED_UPLOAD_STORE_FILE')) {
      gradle = gradle.replace(/signingConfigs \{/, (m) => m + UPLOAD_CONFIG);
      gradle = gradle.replace(
        /(release \{[^}]*?)signingConfig signingConfigs\.debug/,
        (_, head) => head + RELEASE_SIGNING,
      );
      if (!gradle.includes(RELEASE_SIGNING)) {
        throw new Error('with-upload-signing: could not find the release signingConfig in app/build.gradle');
      }
    }
    if (!gradle.includes('with-upload-signing: never sign')) gradle += RELEASE_GUARD;
    mod.modResults.contents = gradle;
    return mod;
  });
};
