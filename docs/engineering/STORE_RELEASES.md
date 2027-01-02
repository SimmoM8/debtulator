# Store releases

The [listing draft](STORE_LISTING_DRAFT.md) contains proposed store text and asset guidance.

Use the [store setup checklist](STORE_SETUP_CHECKLIST.md) to track the owner actions for each console.

## First release

Target the first submission or release action before 1 January 2027. Store review and production access are controlled by Apple and Google. A successful upload alone does not publish an app.

1. Confirm Apple Developer membership, App Store Connect app record for `com.debtulator.app`, agreements and signing credentials. Confirm the Play Console app record for the same package and Play App Signing. Keep signing keys in EAS or an approved secret store.
2. Check Play Console production access. New personal accounts created after 13 November 2023 require 12 continuously opted-in closed testers for 14 days before applying. If this applies and testing has not started, a 1 January public release is not achievable. Start closed testing immediately.
3. Establish the production API URL and verify health, signup, email confirmation, sign-in and sync on real devices. The previously used Render beta endpoint was timing out in the 30 December check. Confirm the deployed SHA and database migration state. Supabase is live data. Do not reset it.
4. Configure `EXPO_PUBLIC_API_URL` in the EAS **production** environment as a plain-text public URL. Never put secrets in `EXPO_PUBLIC_*`. Confirm EAS signing credentials and the remote version counters exceed any builds already uploaded to either store. Use `eas build:version:set` if needed after checking both consoles.
5. Create an Expo access token with the required project access. Add it as `EXPO_TOKEN` to both GitHub environments `mobile-build` and `mobile-store-submission`. Configure Apple submission credentials and a Google service account with access to this app in EAS. The first Play upload may need to be done manually in Play Console before API submissions work.
6. Complete privacy policy and support URLs, store descriptions, screenshots, age ratings, data safety and Apple privacy declarations. Provide reviewer access and instructions for authenticated flows. Account creation requires in-app account deletion and a working Google deletion web URL. Verify actual deletion of associated data and document any legitimate retention before submission. No complete deletion flow was found in the current source.
7. Test a signed build on iOS and Android. Cover fresh install, upgrade with existing local data, offline creation and recovery, linked debt approval, repayment and correction, sign-out and sign-in, and API failure handling. Record device, build ID, SHA and results. Resolve blocking defects before public release.

## Repeatable release

1. Merge reviewed changes to `main` with the Integration Gate passing. Align `mobile/package.json` and `mobile/app.json` versions and draft release notes. For a stabilization line use `release/mobile/X.Y` as described in [Release Workflow](RELEASE_WORKFLOW.md).
2. Tag the approved commit `mobile-vX.Y.Z-rc.N` for internal testing or `mobile-vX.Y.Z` for the final candidate. Never move a tag. Push the tag after reviewing the exact SHA.
3. In GitHub Actions run **Mobile release** from `main` with that tag. It verifies ancestry and version, runs quality checks, checks production API health and builds both signed store binaries. The run records the exact SHA and EAS build IDs. Leave **submit** off for a build-only run.
4. For a fresh build and internal submission in one run, enable **submit**. The `mobile-store-submission` environment requires reviewer approval. Submission sends the exact builds from that run to TestFlight and Play internal testing. It does not publish to the public stores. The workflow currently builds again when rerun; to submit a previously tested build, use `eas submit --platform ios|android --profile production --id BUILD_ID --non-interactive --wait` from the matching tag after approval.
5. Test the exact uploaded builds. Select the approved build in App Store Connect, complete review and choose the desired release option. Promote the tested Android artifact in Play Console after any required closed testing and production access approval. Record store status, IDs and SHA in the release record. Use staged rollout for later updates where available.
6. For a fix, merge it to `main`, backport to the supported release line if needed, increment the patch version and create a new tag. Remote changes must remain compatible with installed versions. Deploy additive backend changes first and verify health. Roll forward database migrations.

GitHub environment secrets and EAS credentials are intentionally absent from source. Configure store permissions and review gates before the first run. Build success does not establish device acceptance or store approval.
