---
name: app-store-compliance
description: Deterministic pre-submission compliance audit and release gate for iOS (Apple App Store) and Android (Google Play) apps across Expo, React Native, Flutter, Capacitor, and native targets. Covers PrivacyInfo.xcprivacy manifests, in-app account deletion 5.1.1(v), export compliance, purpose strings, restricted Android permissions, external payments/IAP, and optional bridging to the external ORA-2.3 playbook.
---

# App Store & Google Play Compliance

## Role & Activation Scope
- **Owners**: `SecurityGuardrail` (`Security Officer`) + `QualityHealthAuditor` (`Chief Medical Officer`).
- **Activation**: Deploy and enforce **only** on repositories with an active mobile surface (`apps/mobile`, `expo`, `react-native`, `flutter`, `capacitor`, `ios/`, `android/`, or `APP_STORE_COMPLIANCE=true`). Non-mobile web/CLI/data repositories omit this skill completely.

---

## 1. Two-Layer Clean-License Architecture
1. **Layer 1 (Integrated MIT / Zero-Dependency Runtime)**:
   - Deterministic guard hook `.agents/hooks/app-store-compliance-guard.js` (`preToolUse` on submit/release commands and `--audit` CLI).
   - Evaluates store-blocking checks locally without network calls:
     - `APPSTORE_PRIVACY_MANIFEST_MISSING` (`CRITICAL`): missing `PrivacyInfo.xcprivacy` or `expo.ios.privacyManifests` when native iOS or required-reason packages are present.
     - `APPSTORE_ACCOUNT_DELETION_MISSING` (`CRITICAL`): mobile signup/registration without an in-app deletion action (`Apple 5.1.1(v)` / Google Play Data Deletion).
     - `APPSTORE_APP_IDENTIFIERS_MISSING` (`CRITICAL`): missing or placeholder `ios.bundleIdentifier` / `android.package`.
     - `APPSTORE_IOS_PURPOSE_STRINGS` (`CRITICAL`): camera/location plugins without `NS*UsageDescription` (`>=15` chars) or duplicated `NSLocationAlwaysAndWhenInUseUsageDescription`.
     - `APPSTORE_READINESS_FAILED` (`CRITICAL`): `.app-review-readiness.json` contains a `"fail"` manual check.
     - `HIGH` checks: `APPSTORE_IOS_EXPORT_COMPLIANCE` (`ITSAppUsesNonExemptEncryption`), `APPSTORE_ANDROID_DEPRECATED_PERMISSIONS` (`READ/WRITE_EXTERNAL_STORAGE`, target API `< 35`), `APPSTORE_EXTERNAL_PAYMENT_RISK`, `APPSTORE_PRIVACY_POLICY_MISSING`, `APPSTORE_PLACEHOLDER_CONTENT`, `APPSTORE_MOBILE_SENSITIVE_STORAGE`.
2. **Layer 2 (Optional External Playbook Bridge — `LicenseRef-OpenRoots-ORA-2.3`)**:
   - Supports optional execution of `https://github.com/mjmirza/app-store-compliance` (`app-store-compliance-guard.sh`) when installed **outside** the MIT repository (via `APP_STORE_COMPLIANCE_DIR` or `~/.config/agent-governance/tools/app-store-compliance`).
   - Consult `references/upstream-playbook-bridge.md` for safe installation, license terms, and metadata/deadline scripts.

---

## 2. Standard Audit & Pre-Submission Commands
```bash
# Run built-in Layer 1 audit (JSON verdict + findings)
node .agents/hooks/app-store-compliance-guard.js --audit .

# Create manual attestation checklist inside the mobile app directory
node .agents/hooks/app-store-compliance-guard.js --init-readiness .

# Run Layer 1 + external ORA-2.3 Layer 2 scan (if installed)
node .agents/hooks/app-store-compliance-guard.js --audit . --deep
```
- Also available via framework CLIs: `stng app-store [dir]` and `iss app-store [dir]`.
- Emergency local override on `preToolUse` shell submit commands only when explicitly authorized by the user: `APP_STORE_GUARD_OK=1`.

---

## 3. Audit Output Contract
When reporting an App Store / Google Play audit:
1. List every detected finding in a table ranked by severity (`CRITICAL`, `HIGH`, `WARNING`), including rule ID, platform, `file:line` or config path, guideline reference, and minimal fix.
2. Never mark a submission as `CLEAR` while any `CRITICAL` finding or `"fail"` readiness item remains open.
3. Separate automated code/config proof from manual store readiness items in `references/pre-submission-checklist.md` and `.app-review-readiness.json` (demo account, live backend, screenshots, App Store Connect Nutrition Labels, Google Play Data Safety, closed testing quota).
