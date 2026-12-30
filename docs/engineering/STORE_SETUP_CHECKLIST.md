# Debtulator store setup checklist

## Apple App Store

Owner reports Apple Developer enrollment and the 999 kr payment completed. Confirm membership is active and App Store Connect access works. The previous console check showed the account was not yet enabled.

- [x] Enroll in the [Apple Developer Program](https://developer.apple.com/programs/enroll/) or sign in with the Apple Account already enrolled. Membership is generally US$99 per year or local equivalent.
- [ ] Complete identity verification, membership payment and any pending agreements.
- [ ] In [App Store Connect](https://appstoreconnect.apple.com/apps), create a new iOS app named Debtulator using bundle ID `com.debtulator.app`. Suggested SKU `debtulator-ios`.
- [ ] Configure EAS signing and App Store Connect submission access.
- [ ] Fill in description, category, screenshots, support URL, privacy policy, privacy disclosures, age rating and review instructions.
- [ ] Upload a signed build to TestFlight and test it on an iPhone.
- [ ] Ensure account deletion works in the app and associated data is handled correctly.
- [ ] Select the tested build, submit for review and release after approval.

## Google Play

Last observed in Safari on 30 December 2026, Play Console reported the developer account closed for inactivity. Check the [Policy status](https://play.google.com/console/) message. Google directs the owner to create a new account for this closure.

- [ ] The owner confirmed the closed Play account uses their main Gmail. Check whether their existing Outlook address already has a Google Account. If not, create a Google Account using that existing email without creating a Gmail inbox, then register for Play Console. See [Google Account setup](https://support.google.com/accounts/answer/27441).
- [ ] Register an eligible [Play Console developer account](https://play.google.com/console/signup). Review the agreement, pay the US$25 registration fee and complete identity/contact verification.
- [ ] Create Debtulator in Play Console with package `com.debtulator.app`.
- [ ] Set up Play App Signing and EAS submission credentials. Upload the first Android App Bundle manually if required.
- [ ] Fill in the listing, icon, feature graphic, screenshots, contact details, privacy policy, Data safety, account deletion web URL, content rating and app access instructions.
- [ ] Verify in-app account deletion and associated data handling.
- [ ] Test through the internal track. If the personal-account testing rule applies, run a closed test with at least 12 continuously opted-in testers for 14 days, then apply for production access.
- [ ] Promote the tested build to production and submit for review. Publish after approval.

## GitHub and backend

- [ ] Merge [PR #77](https://github.com/SimmoM8/debtulator/pull/77) after CI passes.
- [ ] Configure the EAS production API URL and GitHub environment Expo tokens. Verify the live API, login and sync.
- [ ] Run **Mobile release** in GitHub Actions with an approved version tag. Approve internal store submission when ready.
- [ ] Test the exact uploaded builds, then finish the store steps above.

The 1 January deadline depends on membership, verification and review. A new personal Google account subject to the 14-day test cannot reach public production by 1 January without an already completed qualifying test.
