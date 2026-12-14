package com.debtulator.backend.inbox;

import com.debtulator.backend.agreements.AgreementRepository;
import com.debtulator.backend.profiles.ProfileRepository;
import org.springframework.stereotype.Component;

@Component
public class PaymentInboxRequestSource extends DebtInboxRequestSource {
    public PaymentInboxRequestSource(AgreementRepository agreements, ProfileRepository profiles) {
        super(agreements, profiles);
    }

    @Override
    public InboxRequestType type() {
        return InboxRequestType.PAYMENT;
    }
}
