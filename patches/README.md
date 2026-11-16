# Expo SDK 52 tooling compatibility

The documented React 18 / React Native 0.76 stack uses Expo SDK 52. Scoped npm overrides keep its archive, XML and Metro CSS tools on patched versions without upgrading the native SDK.

`@expo+cli+0.22.28.patch` adapts two CommonJS imports to tar 7's named-export object. Expo's original default-import helper treats tar's `__esModule` marker as evidence of a default export, but tar 7 has none. The patch preserves Expo's existing extraction calls and options. `patch-package --error-on-fail` applies it during installation and fails if the patch cannot apply. Review or remove it when upgrading the CLI.

`metro+0.81.5.patch` supports the scoped `metro` → `image-size` override in `package.json`. It uses image-size's named buffer export and asynchronous `fromFile` entry point while preserving Metro's asset hashing, resolution variants and archive-buffer path. The file reader retains image-size's bounded header reads. This removes the vulnerable 1.x parser without changing Expo SDK 52, React Native 0.76 or Metro's version. The override and patch must be reviewed together when upgrading Metro.

`src/core/security/__tests__/metroImageSize.test.ts` exercises actual Metro buffer/file metadata calls and malformed HEIF/JXL/ICNS data, including incorrect file extensions. Disposable subprocesses enforce a deadline so a parser loop fails CI instead of hanging it. Normal asset types, resolution variants, empty-file rejection and the single pinned parser resolution are covered.

Verification covers a clean install, Expo's Windows JavaScript archive-extraction path, a plist roundtrip, resolved app configuration and Android/iOS Hermes exports. These checks do not certify all native build or runtime flows. The dependency audit remains a report; remaining findings require separate review before release.
