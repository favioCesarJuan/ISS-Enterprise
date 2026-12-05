# Mobile Store Pre-Submission Checklist (Apple App Store & Google Play)

Static scans inspect code, `app.json`, and native manifests only. Pair automated `--audit` checks with this human verification list before uploading a release build.

---

## 1. Automated Code & Config Gates (Layer 1)
- [ ] **Privacy Manifest (iOS)**: `PrivacyInfo.xcprivacy` (or `expo.ios.privacyManifests` for managed Expo) covers required-reason APIs (`NSPrivacyAccessedAPITypes` such as UserDefaults/FileTimestamp/SystemBootTime) and `NSPrivacyCollectedDataTypes`.
- [ ] **In-App Account Deletion**: Signup flows have a working in-app delete-account option and backend deletion cascade (`Apple 5.1.1(v)` and Google Play account-deletion rule + public deletion web URL if applicable).
- [ ] **Production Identifiers**: Real reverse-DNS `ios.bundleIdentifier` and `android.package` set in `app.json` (no placeholders).
- [ ] **Export Compliance**: `expo.ios.infoPlist.ITSAppUsesNonExemptEncryption` set (`false` when only standard OS HTTPS/TLS is used).
- [ ] **Permission Purpose Strings**: Every iOS capability (`NSCameraUsageDescription`, `NSLocationWhenInUseUsageDescription`, `NSMicrophoneUsageDescription`, `NSPhotoLibraryUsageDescription`) explains clearly in user-facing copy why data is needed, and avoids unused `NSLocationAlwaysAndWhenInUseUsageDescription`.
- [ ] **Android Target SDK & Scoped Storage**: `targetSdkVersion >= 35` and legacy storage permissions (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`) removed in favor of Android Photo Picker / Scoped Storage (`READ_MEDIA_IMAGES` only where strictly justified).
- [ ] **Payments & Storage Hygiene**: Digital subscriptions/unlocks use StoreKit / Google Play Billing rather than external Stripe/checkout links (or annotate `// @appstore-exempt-physical-goods`), and auth tokens/health PII use `expo-secure-store` / Keychain rather than plain `localStorage`/`AsyncStorage`.

---

## 2. Human Store Readiness Attestation (`.app-review-readiness.json`)
Generate with `node .agents/hooks/app-store-compliance-guard.js --init-readiness .` and set each item to `"pass"`, `"fail"`, or `"n/a"`:
1. **Working Demo Account & Live Backend**: Active reviewer credentials with pre-populated sample data, no OTP/2FA block during review, and production APIs online.
2. **Privacy Labels & Data Safety Parity**: App Store Nutrition Labels and Google Play Data Safety match actual runtime SDK telemetry (analytics, crash reporting, auth providers).
3. **Device-Tested Account Deletion**: End-to-end deletion verified on a physical device or release build.
4. **Screenshots & Store Metadata**: Real UI screenshots matching current binary, no competing platform names, clear support/privacy/EULA links.
5. **2026 Regulatory & Age Disclosures**: Completed updated App Store Connect age-rating questionnaire (`13+`/`16+`/`18+`), EU AI Act / DSA trader status (where reaching EU users), and Play Console closed-test requirements (e.g., 12 testers / 14 days for new personal developer accounts).
