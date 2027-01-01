const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const SANDBOX_FILES = [
  'JarvisSandboxModule.kt',
  'JarvisAgentForegroundService.kt',
  'JarvisSandboxPackage.kt',
  'LocalWorkspaceFallback.kt',
];

const AIDL_FILES = [
  'IJarvisMiniLinuxService.aidl',
  'IMiniLinuxCallback.aidl',
];

const PLUGIN_PACKAGE = 'cn.trumpcard.jarvis.minilinux';
const SERVICE_NAME = '.sandbox.JarvisAgentForegroundService';
const PACKAGE_IMPORT = 'import com.jarvisai.app.sandbox.JarvisSandboxPackage';
const PACKAGE_REGISTER_CALL = 'add(JarvisSandboxPackage())';

/**
 * Copy pure Apache-2.0 Kotlin sandbox source files into android/ during prebuild.
 */
function withJarvisSandboxSources(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const srcDir = path.join(
        modConfig.modRequest.projectRoot,
        'native',
        'android',
        'sandbox',
      );
      const destDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'jarvisai',
        'app',
        'sandbox',
      );

      fs.mkdirSync(destDir, { recursive: true });
      for (const fileName of SANDBOX_FILES) {
        const srcFile = path.join(srcDir, fileName);
        if (!fs.existsSync(srcFile)) {
          throw new Error(
            `[withJarvisSandbox] Missing template source file: ${srcFile}`,
          );
        }
        fs.copyFileSync(srcFile, path.join(destDir, fileName));
      }

      const aidlSrcDir = path.join(
        modConfig.modRequest.projectRoot,
        'native',
        'android',
        'aidl',
        'cn',
        'trumpcard',
        'jarvis',
        'minilinux',
        'aidl',
      );
      const aidlDestDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'aidl',
        'cn',
        'trumpcard',
        'jarvis',
        'minilinux',
        'aidl',
      );
      fs.mkdirSync(aidlDestDir, { recursive: true });
      for (const aidlFile of AIDL_FILES) {
        const srcFile = path.join(aidlSrcDir, aidlFile);
        if (!fs.existsSync(srcFile)) {
          throw new Error(
            `[withJarvisSandbox] Missing AIDL contract file: ${srcFile}`,
          );
        }
        fs.copyFileSync(srcFile, path.join(aidlDestDir, aidlFile));
      }
      return modConfig;
    },
  ]);
}

/**
 * Idempotently declare <queries> package visibility for the optional Mini-Linux
 * plugin APK and register JarvisAgentForegroundService (dataSync).
 */
function withJarvisSandboxManifest(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;

    // 1. <queries><package android:name="cn.trumpcard.jarvis.minilinux"/></queries>
    if (!Array.isArray(manifest.queries)) {
      manifest.queries = [];
    }
    const hasPluginQuery = manifest.queries.some(
      (query) =>
        Array.isArray(query.package) &&
        query.package.some(
          (pkg) => pkg?.$?.['android:name'] === PLUGIN_PACKAGE,
        ),
    );
    if (!hasPluginQuery) {
      if (manifest.queries.length === 0) {
        manifest.queries.push({
          package: [{ $: { 'android:name': PLUGIN_PACKAGE } }],
        });
      } else {
        if (!Array.isArray(manifest.queries[0].package)) {
          manifest.queries[0].package = [];
        }
        manifest.queries[0].package.push({
          $: { 'android:name': PLUGIN_PACKAGE },
        });
      }
    }

    // 2. <service android:name=".sandbox.JarvisAgentForegroundService" .../>
    const application = manifest.application?.[0];
    if (!application) {
      throw new Error(
        '[withJarvisSandbox] AndroidManifest.xml is missing <application>.',
      );
    }
    if (!Array.isArray(application.service)) {
      application.service = [];
    }
    const existingService = application.service.find(
      (svc) => svc?.$?.['android:name'] === SERVICE_NAME,
    );
    if (existingService) {
      existingService.$['android:exported'] = 'false';
      existingService.$['android:foregroundServiceType'] = 'dataSync';
    } else {
      application.service.push({
        $: {
          'android:name': SERVICE_NAME,
          'android:exported': 'false',
          'android:foregroundServiceType': 'dataSync',
        },
      });
    }

    return modConfig;
  });
}

/**
 * Idempotently register JarvisSandboxPackage() in MainApplication.kt.
 */
function withJarvisSandboxMainApplication(config) {
  return withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;

    if (!contents.includes(PACKAGE_IMPORT)) {
      const anchor = 'import expo.modules.ExpoReactHostFactory';
      if (contents.includes(anchor)) {
        contents = contents.replace(anchor, `${anchor}\n${PACKAGE_IMPORT}`);
      } else if (/^import\s+/m.test(contents)) {
        contents = contents.replace(
          /^import\s+/m,
          `${PACKAGE_IMPORT}\nimport `,
        );
      } else {
        contents = contents.replace(
          /^(package\s+[^\n]+\n)/,
          `$1\n${PACKAGE_IMPORT}\n`,
        );
      }
    }

    if (!contents.includes('JarvisSandboxPackage()')) {
      const applyRegex = /(PackageList\(this\)\.packages\.apply\s*\{)/;
      if (!applyRegex.test(contents)) {
        throw new Error(
          '[withJarvisSandbox] Could not find PackageList(this).packages.apply block in MainApplication.kt',
        );
      }
      contents = contents.replace(
        applyRegex,
        `$1\n          ${PACKAGE_REGISTER_CALL}`,
      );
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });
}

function withJarvisSandboxAppBuildGradle(config) {
  return withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!/buildFeatures\s*\{[^}]*aidl\s+true/m.test(contents)) {
      contents = contents.replace(
        /(namespace\s+['"]com\.jarvisai\.app['"])/,
        '$1\n    buildFeatures {\n        aidl true\n    }',
      );
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });
}

function withJarvisSandbox(config) {
  let result = config;
  result = withJarvisSandboxSources(result);
  result = withJarvisSandboxManifest(result);
  result = withJarvisSandboxMainApplication(result);
  result = withJarvisSandboxAppBuildGradle(result);
  return result;
}

module.exports = withJarvisSandbox;
