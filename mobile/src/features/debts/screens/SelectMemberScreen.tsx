import { router, Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView } from "react-native";

import { toolbarIcons } from "@/src/components/navigation/toolbarIcons";
import { ListState } from "@/src/components/states/ListState";

import { useDebtForm } from "@/src/features/debts/state/DebtFormProvider";

import { MembersList } from "@/src/features/members/components/MembersList";
import { useMembers } from "@/src/features/members/hooks/useMembers";
import { buildMembersScreenModel } from "@/src/features/members/model/MembersScreenModel";
import { openNewMember } from "@/src/features/members/operations/openNewMember";

export function SelectMemberScreen() {
  const draft = useDebtForm();

  const members = useMembers();

  const { from } = useLocalSearchParams<{
    from?: string;
  }>();

  const isChangingMember = from === "new-debt";

  const [searchQuery, setSearchQuery] = useState("");

  const normalizedSearchQuery = searchQuery.trim().toLocaleLowerCase();

  const { items } = useMemo(
    () => buildMembersScreenModel(members.data),
    [members.data],
  );
  const filteredMembers = useMemo(() => {
    if (!normalizedSearchQuery) {
      return items;
    }

    return items.filter((member) =>
      member.displayName.toLocaleLowerCase().includes(normalizedSearchQuery),
    );
  }, [items, normalizedSearchQuery]);

  function close() {
    draft.reset();

    router.dismiss();
  }

  function selectMember(memberId: string) {
    draft.setMemberId(memberId);

    if (isChangingMember) {
      router.back();

      return;
    }

    router.replace("/(main)/(modals)/debt/new");
  }

  const showList =
    !members.loading && members.error === null && filteredMembers.length > 0;

  return (
    <>
      {isChangingMember ? (
        <Stack.Screen.BackButton displayMode="minimal" />
      ) : (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            icon={toolbarIcons.close}
            accessibilityLabel="Close"
            onPress={close}
          />
        </Stack.Toolbar>
      )}

      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={toolbarIcons.plus}
          accessibilityLabel="Add member"
          onPress={() => {
            openNewMember({
              selectFor: "debt",
            });
          }}
        />
      </Stack.Toolbar>

      <Stack.SearchBar
        placeholder="Search Members"
        onChangeText={(event) => {
          setSearchQuery(event.nativeEvent.text ?? "");
        }}
      />

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        {showList ? (
          <MembersList items={filteredMembers} onPressItem={selectMember} />
        ) : (
          <ListState
            loading={members.loading}
            error={members.error?.message ?? null}
            totalCount={members.data.length}
            visibleCount={filteredMembers.length}
            loadingState={{
              title: "Loading members…",
              message: "Your members are being loaded.",
            }}
            emptyState={{
              title: "No members yet",
              message: "Add a member before creating a debt.",
            }}
            noResultsState={
              normalizedSearchQuery
                ? {
                    title: "No matching members",
                    message: `No members match “${searchQuery.trim()}”.`,
                  }
                : undefined
            }
            errorState={{
              title: "Couldn’t load members",
              message: "Your members couldn’t be loaded. Try again.",
            }}
            onRetry={members.refresh}
          />
        )}
      </ScrollView>
    </>
  );
}
