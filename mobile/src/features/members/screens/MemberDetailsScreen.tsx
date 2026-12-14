import { router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { SegmentedControl } from "@/src/components/controls";
import { toolbarIcons } from "@/src/components/navigation/toolbarIcons";
import { openManagePayments } from "@/src/features/payments/operations/openPayment";
import { SolidScreen } from "@/src/components/layout";
import { useMemberLedger } from "@/src/features/payments/hooks/usePaymentData";
import { buildDebtListItems } from "@/src/features/debts/model/DebtsScreenModel";
import { MemberDetailsHeader } from "@/src/features/members/components/MemberDetailsHeader";
import { useLinkedMemberUsername } from "@/src/features/members/hooks/useLinkedMemberUsername";
import {
  MEMBER_DETAILS_SECTIONS,
  MEMBER_DETAILS_TRANSITION_DURATION,
  type MemberDetailsSection,
} from "@/src/features/members/screens/member-details/memberDetailsSections";
import {
  MemberActivitySection,
  MemberDebtsSection,
  MemberOverviewSection,
} from "@/src/features/members/screens/member-details/sections";
import { spacing, useAppTheme } from "@/src/theme";

const SECTION_TRANSITION = {
  duration: MEMBER_DETAILS_TRANSITION_DURATION,
  easing: Easing.inOut(Easing.ease),
  reduceMotion: ReduceMotion.System,
};

export function MemberDetailsScreen() {
  const params = useLocalSearchParams<{ memberId?: string }>();
  const memberId = typeof params.memberId === "string" ? params.memberId : null;
  const { colors } = useAppTheme();
  const { data, error, refresh } = useMemberLedger(memberId ?? "");
  const member = data?.member;
  const linkedUsername = useLinkedMemberUsername(
    memberId,
    member?.linkedUserId ?? null,
  );
  const [section, setSection] = useState<MemberDetailsSection>("overview");
  const collapseProgress = useSharedValue(0);
  const contentProgress = useSharedValue(1);

  const editDisplayName = useCallback(() => {
    if (!memberId) {
      return;
    }

    router.push({
      pathname: "/(main)/(modals)/member/edit-name",
      params: { memberId },
    });
  }, [memberId]);

  const contentStyle = useAnimatedStyle(() => ({
    opacity: contentProgress.value,
    transform: [{ translateY: (1 - contentProgress.value) * spacing.sm }],
  }));

  const changeSection = useCallback(
    (nextSection: MemberDetailsSection) => {
      if (nextSection === section) {
        return;
      }

      collapseProgress.set(
        withTiming(nextSection === "overview" ? 0 : 1, SECTION_TRANSITION),
      );
      contentProgress.set(0);
      contentProgress.set(withTiming(1, SECTION_TRANSITION));
      setSection(nextSection);
    },
    [collapseProgress, contentProgress, section],
  );

  const items = useMemo(() => {
    if (!data) return [];
    const debts = [...data.ledger.eligible.values()].map(debt => ({
      ...debt, remaining: data.ledger.remaining.get(debt.id),
    }));
    return buildDebtListItems(debts, [data.member]);
  }, [data]);

  return (
    <>
      <Stack.Screen options={{ title: member?.displayName ?? "Member" }} />

      {memberId && data?.enabled && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu icon={toolbarIcons.ellipsis}>
            <Stack.Toolbar.MenuAction onPress={() => openManagePayments({ memberId })}>
              Manage payments
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      )}
      <SolidScreen>
        {member && data ? (
          <>
            <MemberDetailsHeader
              member={member}
              linked={member.linkedUserId !== null}
              linkedUsername={linkedUsername}
              compact={section !== "overview"}
              collapseProgress={collapseProgress}
              onEditDisplayName={editDisplayName}
            />

            <View style={styles.sectionControl}>
              <SegmentedControl
                value={section}
                options={MEMBER_DETAILS_SECTIONS}
                onChange={changeSection}
                variant="onBrand"
              />
            </View>

            <Animated.View style={contentStyle}>
              {section === "overview" ? (
                <MemberOverviewSection
                  data={data}
                  onEditDisplayName={editDisplayName}
                />
              ) : null}

              {section === "debts" ? (
                <MemberDebtsSection
                  memberName={member.displayName}
                  items={items}
                  loading={false}
                  error={error ?? null}
                  onRetry={refresh}
                />
              ) : null}

              {section === "activity" ? <MemberActivitySection /> : null}
            </Animated.View>
          </>
        ) : error ? (
          <Pressable accessibilityRole="button" onPress={refresh} style={styles.sectionControl}>
            <Text style={{ color: colors.onHeroBackground }}>{error} Tap to retry.</Text>
          </Pressable>
        ) : null}
      </SolidScreen>
    </>
  );
}

const styles = StyleSheet.create({
  sectionControl: {
    width: "100%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
});
