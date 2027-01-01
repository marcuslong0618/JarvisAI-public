const fs = require('node:fs');
const path = require('node:path');
const {
  IOSConfig,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
  withXcodeProject,
} = require('@expo/config-plugins');

const IOS_SANDBOX_FILES = [
  'IosWorkspaceManager.swift',
  'IosWorkspaceFileService.swift',
  'IosCommandBackend.swift',
  'IosRuntimeHealthManager.swift',
  'IosPythonBridge.h',
  'IosPythonBridge.m',
  'IosPythonRunner.swift',
  'IosGitBridge.h',
  'IosGitBridge.m',
  'IosUnixBridge.h',
  'IosUnixBridge.m',
  'IosGitAndUnixProvider.swift',
  'JarvisSandboxModule.swift',
  'JarvisSandboxModule.m',
];

const IOS_SANDBOX_SOURCE_FILES = IOS_SANDBOX_FILES.filter(
  (name) => name.endsWith('.swift') || name.endsWith('.m'),
);

const IOS_DYNAMIC_XCFRAMEWORKS = [
  'Python.xcframework',
  'ios_system.xcframework',
];

const IOS_STATIC_XCFRAMEWORKS = [
  'Clibgit2.xcframework',
];

const IOS_SYSTEM_FRAMEWORKS = [
  'JavaScriptCore.framework',
  'Security.framework',
  'CoreFoundation.framework',
  'libiconv.tbd',
];

const IOS_BRIDGING_IMPORTS = [
  '#import <React/RCTBridgeModule.h>',
  '#import <React/RCTEventEmitter.h>',
  '#import "Sandbox/IosPythonBridge.h"',
  '#import "Sandbox/IosGitBridge.h"',
  '#import "Sandbox/IosUnixBridge.h"',
];

const SANDBOX_FILES = [
  'JarvisSandboxModule.kt',
  'JarvisAgentForegroundService.kt',
  'JarvisSandboxPackage.kt',
  'LocalWorkspaceFallback.kt',
  'OutputLimiter.kt',
  'ProcessGroupTerminator.kt',
  'ProotRunner.kt',
  'RuntimeHealthManager.kt',
  'SandboxPolicy.kt',
  'WorkspaceFileService.kt',
  'WorkspaceManager.kt',
];

const SERVICE_NAME = '.sandbox.JarvisAgentForegroundService';
const PACKAGE_IMPORT = 'import com.jarvisai.app.sandbox.JarvisSandboxPackage';
const PACKAGE_REGISTER_CALL = 'add(JarvisSandboxPackage())';
const COMMONS_COMPRESS_DEP = 'implementation("org.apache.commons:commons-compress:1.27.1")';

/**
 * Copy sandbox Kotlin source files (Apache-2.0) into android/ during prebuild.
 * PRoot native binaries (.so) and Alpine minirootfs asset are fetched separately
 * via scripts/fetch-android-minilinux-assets.sh and are never committed to Git.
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

      // Clean up legacy AIDL directory from pre-3.2.0 external plugin builds.
      const legacyAidlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'aidl',
        'cn',
        'trumpcard',
        'jarvis',
        'minilinux',
      );
      if (fs.existsSync(legacyAidlDir)) {
        fs.rmSync(legacyAidlDir, { recursive: true, force: true });
      }
      return modConfig;
    },
  ]);
}

/**
 * Configure Android 10+ W^X compliance (extractNativeLibs="true") and register
 * JarvisAgentForegroundService (dataSync).
 */
function withJarvisSandboxManifest(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const application = manifest.application?.[0];
    if (!application) {
      throw new Error(
        '[withJarvisSandbox] AndroidManifest.xml is missing <application>.',
      );
    }

    // Android 10+ W^X compliance: extract jniLibs/*.so to nativeLibraryDir
    // so ProcessBuilder can execute libproot.so without triggering EACCES.
    application.$['android:extractNativeLibs'] = 'true';

    // Remove legacy external plugin <queries> entry if present.
    if (Array.isArray(manifest.queries)) {
      for (const query of manifest.queries) {
        if (Array.isArray(query.package)) {
          query.package = query.package.filter(
            (pkg) => pkg?.$?.['android:name'] !== 'cn.trumpcard.jarvis.minilinux',
          );
        }
      }
      manifest.queries = manifest.queries.filter(
        (query) =>
          (Array.isArray(query.package) && query.package.length > 0) ||
          (Array.isArray(query.intent) && query.intent.length > 0) ||
          (Array.isArray(query.provider) && query.provider.length > 0),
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

/**
 * Configure android/app/build.gradle for built-in PRoot single APK:
 * - Force packagingOptions.jniLibs.useLegacyPackaging = true (Android 10+ W^X)
 * - Prevent aapt compression of Alpine minirootfs asset
 * - Add commons-compress for tar.gz extraction
 * - Remove obsolete AIDL buildFeatures block
 */
function withJarvisSandboxAppBuildGradle(config) {
  return withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;

    // 1. Remove obsolete buildFeatures { aidl true } injected by pre-3.2.0 config.
    contents = contents.replace(/\n\s*buildFeatures\s*\{\s*aidl\s+true\s*\}/g, '');

    // 2. Force jniLibs.useLegacyPackaging = true
    if (/packagingOptions\s*\{[\s\S]*?jniLibs\s*\{[\s\S]*?\}/m.test(contents)) {
      contents = contents.replace(
        /(jniLibs\s*\{)([\s\S]*?)(\})/m,
        (_match, open, _body, close) => `${open}\n            useLegacyPackaging true\n        ${close}`,
      );
    } else if (/android\s*\{/m.test(contents)) {
      contents = contents.replace(
        /(android\s*\{)/,
        `$1\n    packagingOptions {\n        jniLibs {\n            useLegacyPackaging true\n        }\n    }`,
      );
    }

    // 3. Avoid compressing rootfs archive asset
    if (!contents.includes("noCompress")) {
      if (/androidResources\s*\{/m.test(contents)) {
        contents = contents.replace(
          /(androidResources\s*\{)/,
          `$1\n        noCompress += ['gz', 'tar', 'tgz', 'bin']`,
        );
      } else if (/android\s*\{/m.test(contents)) {
        contents = contents.replace(
          /(android\s*\{)/,
          `$1\n    androidResources {\n        noCompress += ['gz', 'tar', 'tgz', 'bin']\n    }`,
        );
      }
    }

    // 4. Add commons-compress dependency for Alpine tar.gz extraction
    if (!contents.includes('org.apache.commons:commons-compress')) {
      const depAnchor = 'implementation("com.facebook.react:react-android")';
      if (contents.includes(depAnchor)) {
        contents = contents.replace(
          depAnchor,
          `${depAnchor}\n    ${COMMONS_COMPRESS_DEP}`,
        );
      } else if (/dependencies\s*\{/m.test(contents)) {
        contents = contents.replace(
          /(dependencies\s*\{)/,
          `$1\n    ${COMMONS_COMPRESS_DEP}`,
        );
      }
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });
}

/**
 * Copy iOS sandbox Swift/ObjC source files (Apache-2.0) into ios/<App>/Sandbox/
 * and ensure the Swift bridging header imports React Native bridge headers.
 */
function withJarvisSandboxIosSources(config) {
  return withDangerousMod(config, [
    'ios',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const iosRoot = modConfig.modRequest.platformProjectRoot;
      const projectName = IOSConfig.XcodeUtils.getProjectName(projectRoot);
      const srcDir = path.join(projectRoot, 'native', 'ios', 'sandbox');
      const appDir = path.join(iosRoot, projectName);
      const destDir = path.join(appDir, 'Sandbox');

      fs.mkdirSync(destDir, { recursive: true });
      for (const fileName of IOS_SANDBOX_FILES) {
        const srcFile = path.join(srcDir, fileName);
        if (!fs.existsSync(srcFile)) {
          throw new Error(
            `[withJarvisSandbox] Missing iOS sandbox template file: ${srcFile}`,
          );
        }
        fs.copyFileSync(srcFile, path.join(destDir, fileName));
      }

      // Copy fetched Phase 2 vendor XCFrameworks & python-stdlib (if present) into ios/<App>/Vendor/
      const vendorSrcDir = path.join(projectRoot, 'native', 'ios', 'vendor');
      const vendorDestDir = path.join(appDir, 'Vendor');
      if (fs.existsSync(vendorSrcDir)) {
        fs.mkdirSync(vendorDestDir, { recursive: true });
        for (const item of [
          ...IOS_DYNAMIC_XCFRAMEWORKS,
          ...IOS_STATIC_XCFRAMEWORKS,
          'python-stdlib',
        ]) {
          const srcItem = path.join(vendorSrcDir, item);
          const dstItem = path.join(vendorDestDir, item);
          if (fs.existsSync(srcItem)) {
            if (fs.existsSync(dstItem)) {
              fs.rmSync(dstItem, { recursive: true, force: true });
            }
            fs.cpSync(srcItem, dstItem, { recursive: true, verbatimSymlinks: true });
          }
        }
      }

      const bridgingHeaderPath = path.join(
        appDir,
        `${projectName}-Bridging-Header.h`,
      );
      let headerContents = fs.existsSync(bridgingHeaderPath)
        ? fs.readFileSync(bridgingHeaderPath, 'utf8')
        : '//\n// Use this file to import your target\'s public headers that you would like to expose to Swift.\n//\n';

      let changed = false;
      for (const imp of IOS_BRIDGING_IMPORTS) {
        if (!headerContents.includes(imp)) {
          headerContents = `${headerContents.trimEnd()}\n${imp}\n`;
          changed = true;
        }
      }
      if (changed || !fs.existsSync(bridgingHeaderPath)) {
        fs.writeFileSync(bridgingHeaderPath, headerContents, 'utf8');
      }

      return modConfig;
    },
  ]);
}

function hasFrameworkInTargetPhase(project, targetUuid, frameworkName) {
  const nativeTargets = project.pbxNativeTargetSection();
  const target = nativeTargets?.[targetUuid];
  if (!target || !Array.isArray(target.buildPhases)) {
    return false;
  }
  const frameworkPhases = project.hash.project.objects.PBXFrameworksBuildPhase || {};
  const buildFiles = project.pbxBuildFileSection() || {};
  const fileRefs = project.pbxFileReferenceSection() || {};

  for (const phaseEntry of target.buildPhases) {
    const phase = frameworkPhases[phaseEntry.value];
    if (!phase || !Array.isArray(phase.files)) continue;
    for (const fileEntry of phase.files) {
      const bf = buildFiles[fileEntry.value];
      if (!bf) continue;
      const fr = fileRefs[bf.fileRef];
      const name = String(fr?.name || fr?.path || fileEntry.comment || '').replace(/"/g, '');
      if (name === frameworkName || name.endsWith(`/${frameworkName}`)) {
        return true;
      }
    }
  }
  return false;
}

function hasSourceFileInTarget(project, targetUuid, fileName) {
  const nativeTargets = project.pbxNativeTargetSection();
  const target = nativeTargets?.[targetUuid];
  if (!target || !Array.isArray(target.buildPhases)) {
    return false;
  }
  const sourcesPhases = project.hash.project.objects.PBXSourcesBuildPhase || {};
  const buildFiles = project.pbxBuildFileSection() || {};
  const fileRefs = project.pbxFileReferenceSection() || {};

  for (const phaseEntry of target.buildPhases) {
    const phase = sourcesPhases[phaseEntry.value];
    if (!phase || !Array.isArray(phase.files)) continue;
    for (const fileEntry of phase.files) {
      const bf = buildFiles[fileEntry.value];
      if (!bf) continue;
      const fr = fileRefs[bf.fileRef];
      const name = String(fr?.name || fr?.path || fileEntry.comment || '').replace(/"/g, '');
      if (name === fileName || name.endsWith(`/${fileName}`)) {
        return true;
      }
    }
  }
  return false;
}

function ensureFileRef(project, groupPath, relativePath, fileName, lastKnownFileType) {
  const fileRefs = project.pbxFileReferenceSection() || {};
  const existingKey = Object.keys(fileRefs).find((key) => {
    if (key.endsWith('_comment')) return false;
    const ref = fileRefs[key];
    const refPath = String(ref?.path || '').replace(/"/g, '');
    const refName = String(ref?.name || '').replace(/"/g, '');
    return refPath === relativePath || refName === fileName || refPath === fileName;
  });
  if (existingKey) return existingKey;

  const refUuid = project.generateUuid();
  fileRefs[refUuid] = {
    isa: 'PBXFileReference',
    lastKnownFileType,
    name: fileName,
    path: relativePath,
    sourceTree: '"<group>"',
  };
  fileRefs[`${refUuid}_comment`] = fileName;

  const groupKey = project.findPBXGroupKey({ path: groupPath }) || project.findPBXGroupKey({ name: groupPath });
  const groups = project.hash.project.objects.PBXGroup || {};
  if (groupKey && groups[groupKey] && Array.isArray(groups[groupKey].children)) {
    const alreadyChild = groups[groupKey].children.some((c) => c.value === refUuid);
    if (!alreadyChild) {
      groups[groupKey].children.push({ value: refUuid, comment: fileName });
    }
  }
  return refUuid;
}

function hasBuildFileInPhase(project, phase, fileName) {
  if (!phase || !Array.isArray(phase.files)) return false;
  const buildFiles = project.pbxBuildFileSection() || {};
  const fileRefs = project.pbxFileReferenceSection() || {};
  return phase.files.some((entry) => {
    const bf = buildFiles[entry.value];
    if (!bf) return false;
    const fr = fileRefs[bf.fileRef];
    const name = String(fr?.name || fr?.path || entry.comment || '').replace(/"/g, '');
    return name === fileName || name.endsWith(`/${fileName}`);
  });
}

function ensureEmbedFrameworksPhase(project, target) {
  const copyPhases = project.hash.project.objects.PBXCopyFilesBuildPhase || {};
  project.hash.project.objects.PBXCopyFilesBuildPhase = copyPhases;
  for (const entry of target.target.buildPhases || []) {
    const phase = copyPhases[entry.value];
    if (phase && String(phase.dstSubfolderSpec) === '10' && String(phase.name || '').includes('Embed Frameworks')) {
      return phase;
    }
  }
  const phaseUuid = project.generateUuid();
  copyPhases[phaseUuid] = {
    isa: 'PBXCopyFilesBuildPhase',
    buildActionMask: 2147483647,
    dstPath: '""',
    dstSubfolderSpec: 10,
    files: [],
    name: '"Embed Frameworks"',
    runOnlyForDeploymentPostprocessing: 0,
  };
  copyPhases[`${phaseUuid}_comment`] = 'Embed Frameworks';
  target.target.buildPhases.push({ value: phaseUuid, comment: 'Embed Frameworks' });
  return copyPhases[phaseUuid];
}

function appendUniqueBuildSetting(buildSettings, key, value) {
  const current = buildSettings[key];
  if (!current) {
    buildSettings[key] = ['"$(inherited)"', value];
    return;
  }
  if (Array.isArray(current)) {
    const stripped = value.replace(/"/g, '');
    if (!current.some((item) => String(item).replace(/"/g, '') === stripped)) {
      current.push(value);
    }
  } else {
    const str = String(current);
    const stripped = value.replace(/"/g, '');
    if (!str.includes(stripped)) {
      buildSettings[key] = [str, value];
    }
  }
}

/**
 * Register iOS sandbox Swift/ObjC sources in Xcode project build phases,
 * configure Swift bridging header, link/embed Phase 2 XCFrameworks & python-stdlib,
 * and link required Apple system frameworks/libraries idempotently.
 */
function withJarvisSandboxIosXcodeProject(config) {
  return withXcodeProject(config, (modConfig) => {
    const project = modConfig.modResults;
    const projectRoot = modConfig.modRequest.projectRoot;
    const iosRoot = modConfig.modRequest.platformProjectRoot;
    const projectName = IOSConfig.XcodeUtils.getProjectName(projectRoot);
    const target = IOSConfig.XcodeUtils.getApplicationNativeTarget({
      project,
      projectName,
    });
    const targetUuid = target.uuid;
    const groupPath = `${projectName}/Sandbox`;
    const vendorGroupPath = `${projectName}/Vendor`;
    const vendorDiskDir = path.join(iosRoot, projectName, 'Vendor');

    IOSConfig.XcodeUtils.ensureGroupRecursively(project, groupPath);

    for (const fileName of IOS_SANDBOX_SOURCE_FILES) {
      const filepath = `${groupPath}/${fileName}`;
      if (!hasSourceFileInTarget(project, targetUuid, fileName)) {
        IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
          filepath,
          groupName: groupPath,
          project,
          targetUuid,
        });
      }
    }

    // Ensure Swift bridging header and search paths on the app target.
    const bridgingSetting = `"${projectName}/${projectName}-Bridging-Header.h"`;
    const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
      project,
      target.target.buildConfigurationList,
    );
    for (const [, buildConfig] of configurations) {
      const settings = buildConfig?.buildSettings;
      if (!settings) continue;
      if (!settings.SWIFT_OBJC_BRIDGING_HEADER) {
        settings.SWIFT_OBJC_BRIDGING_HEADER = bridgingSetting;
      }
      appendUniqueBuildSetting(settings, 'FRAMEWORK_SEARCH_PATHS', `"$(PROJECT_DIR)/${projectName}/Vendor"`);
      appendUniqueBuildSetting(settings, 'LD_RUNPATH_SEARCH_PATHS', '"@executable_path/Frameworks"');
    }

    // Link required Apple system frameworks/libraries idempotently.
    const nativeTarget = project.pbxNativeTargetSection()?.[targetUuid];
    const frameworkPhases = project.hash.project.objects.PBXFrameworksBuildPhase || {};
    const resourcesPhases = project.hash.project.objects.PBXResourcesBuildPhase || {};
    const buildFiles = project.pbxBuildFileSection();
    const frameworksPhaseEntry = (nativeTarget?.buildPhases || []).find((entry) => frameworkPhases[entry.value]);
    const frameworksPhase = frameworksPhaseEntry ? frameworkPhases[frameworksPhaseEntry.value] : null;
    const resourcesPhaseEntry = (nativeTarget?.buildPhases || []).find((entry) => resourcesPhases[entry.value]);
    const resourcesPhase = resourcesPhaseEntry ? resourcesPhases[resourcesPhaseEntry.value] : null;

    for (const framework of IOS_SYSTEM_FRAMEWORKS) {
      if (!hasFrameworkInTargetPhase(project, targetUuid, framework)) {
        const added = IOSConfig.XcodeUtils.addFramework({
          project,
          projectName,
          framework,
        });
        if (!added && frameworksPhase) {
          const fileRefs = project.pbxFileReferenceSection() || {};
          const existingRefKey = Object.keys(fileRefs).find((key) => {
            if (key.endsWith('_comment')) return false;
            const ref = fileRefs[key];
            const refName = String(ref?.name || ref?.path || '').replace(/"/g, '');
            return refName === framework || refName.endsWith(`/${framework}`);
          });
          if (existingRefKey) {
            const buildFileUuid = project.generateUuid();
            buildFiles[buildFileUuid] = {
              isa: 'PBXBuildFile',
              fileRef: existingRefKey,
              fileRef_comment: framework,
            };
            buildFiles[`${buildFileUuid}_comment`] = `${framework} in Frameworks`;
            frameworksPhase.files.push({
              value: buildFileUuid,
              comment: `${framework} in Frameworks`,
            });
          }
        }
      }
    }

    // Link (and embed for dynamic) Phase 2 XCFrameworks if staged in ios/<App>/Vendor/
    if (fs.existsSync(vendorDiskDir)) {
      IOSConfig.XcodeUtils.ensureGroupRecursively(project, vendorGroupPath);
      const embedPhase = ensureEmbedFrameworksPhase(project, target);

      for (const xcfw of IOS_DYNAMIC_XCFRAMEWORKS) {
        if (!fs.existsSync(path.join(vendorDiskDir, xcfw))) continue;
        const relPath = `${projectName}/Vendor/${xcfw}`;
        const fileRefUuid = ensureFileRef(project, vendorGroupPath, relPath, xcfw, 'wrapper.xcframework');

        if (frameworksPhase && !hasBuildFileInPhase(project, frameworksPhase, xcfw)) {
          const bfUuid = project.generateUuid();
          buildFiles[bfUuid] = {
            isa: 'PBXBuildFile',
            fileRef: fileRefUuid,
            fileRef_comment: xcfw,
          };
          buildFiles[`${bfUuid}_comment`] = `${xcfw} in Frameworks`;
          frameworksPhase.files.push({ value: bfUuid, comment: `${xcfw} in Frameworks` });
        }

        if (embedPhase && !hasBuildFileInPhase(project, embedPhase, xcfw)) {
          const embedUuid = project.generateUuid();
          buildFiles[embedUuid] = {
            isa: 'PBXBuildFile',
            fileRef: fileRefUuid,
            fileRef_comment: xcfw,
            settings: { ATTRIBUTES: ['CodeSignOnCopy', 'RemoveHeadersOnCopy'] },
          };
          buildFiles[`${embedUuid}_comment`] = `${xcfw} in Embed Frameworks`;
          embedPhase.files.push({ value: embedUuid, comment: `${xcfw} in Embed Frameworks` });
        }
      }

      for (const xcfw of IOS_STATIC_XCFRAMEWORKS) {
        if (!fs.existsSync(path.join(vendorDiskDir, xcfw))) continue;
        const relPath = `${projectName}/Vendor/${xcfw}`;
        const fileRefUuid = ensureFileRef(project, vendorGroupPath, relPath, xcfw, 'wrapper.xcframework');

        if (frameworksPhase && !hasBuildFileInPhase(project, frameworksPhase, xcfw)) {
          const bfUuid = project.generateUuid();
          buildFiles[bfUuid] = {
            isa: 'PBXBuildFile',
            fileRef: fileRefUuid,
            fileRef_comment: xcfw,
          };
          buildFiles[`${bfUuid}_comment`] = `${xcfw} in Frameworks`;
          frameworksPhase.files.push({ value: bfUuid, comment: `${xcfw} in Frameworks` });
        }
      }

      // Add python-stdlib as a Folder Reference to Copy Bundle Resources
      if (fs.existsSync(path.join(vendorDiskDir, 'python-stdlib'))) {
        const relPath = `${projectName}/Vendor/python-stdlib`;
        const fileRefUuid = ensureFileRef(project, vendorGroupPath, relPath, 'python-stdlib', 'folder');
        if (resourcesPhase && !hasBuildFileInPhase(project, resourcesPhase, 'python-stdlib')) {
          const resUuid = project.generateUuid();
          buildFiles[resUuid] = {
            isa: 'PBXBuildFile',
            fileRef: fileRefUuid,
            fileRef_comment: 'python-stdlib',
          };
          buildFiles[`${resUuid}_comment`] = 'python-stdlib in Resources';
          resourcesPhase.files.push({ value: resUuid, comment: 'python-stdlib in Resources' });
        }
      }
    }

    return modConfig;
  });
}

function withJarvisSandbox(config) {
  let result = config;
  result = withJarvisSandboxSources(result);
  result = withJarvisSandboxManifest(result);
  result = withJarvisSandboxMainApplication(result);
  result = withJarvisSandboxAppBuildGradle(result);
  result = withJarvisSandboxIosSources(result);
  result = withJarvisSandboxIosXcodeProject(result);
  return result;
}

module.exports = withJarvisSandbox;
