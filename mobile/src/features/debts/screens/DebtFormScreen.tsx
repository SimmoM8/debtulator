import { Button, Picker, Switch } from "@expo/ui";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import {
  DatePickerDialog as AndroidDatePickerDialog,
  Text as AndroidText,
  TextButton as AndroidTextButton,
  DropdownMenu,
  DropdownMenuItem,
} from "@expo/ui/jetpack-compose";
import {
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";

import { SegmentedControl } from "@/src/components/controls";
import { toolbarIcons } from "@/src/components/navigation/toolbarIcons";
import { createMoney, formatMoney } from "@/src/features/currencies/utils/money";
import { useCurrencyCatalogue } from "@/src/features/currencies/hooks/useCurrencyCatalogue";
import type { Currency } from "@/src/features/currencies/model/Currency";
import { SelectedMemberCard } from "@/src/features/debts/components/SelectedMemberCard";
import type { DebtDirection } from "@/src/features/debts/model/Debt";
import { hasApprovedMember, nextAgreementStatus, sameTerms } from "@/src/features/debts/model/debtEdit";
import { useDebtForm } from "@/src/features/debts/state/DebtFormProvider";
import { useMembers } from "@/src/features/members/hooks/useMembers";
import { formatDate, startOfToday, toDateString } from "@/src/lib/dates";
import { NativeThemeHost, textStyles, useAppTheme } from "@/src/theme";

const DIRECTION_OPTIONS = [
  { value: "you_owe", label: "You owe" },
  { value: "they_owe", label: "They owe" },
] as const satisfies readonly {
  value: DebtDirection;
  label: string;
}[];

const LATEST_ALLOWED_DUE_DATE = new Date(
  Date.now() + 5 * 365 * 24 * 60 * 60 * 1000,
);

export function DebtFormScreen() {
  const theme = useAppTheme();
  const draft = useDebtForm();
  const { currency, setCurrency, setMemberId, original } = draft;
  const locked = original && hasApprovedMember(original);
  const saveLabel = draft.isSaving ? "Saving debt" : original ? "Save debt" : "Create debt";
  const members = useMembers();
  const currencyCatalogue = useCurrencyCatalogue();

  const currencies = useMemo(
    () => currencyCatalogue.data.filter((item) => item.enabled || item.code === original?.money.currencyCode),
    [currencyCatalogue.data, original],
  );

  const { memberId: initialMemberId } = useLocalSearchParams<{
    memberId?: string;
  }>();

  const selectedMember = useMemo(
    () => members.data.find((member) => member.id === draft.memberId) ?? null,
    [draft.memberId, members.data],
  );

  const selectedCurrency = useMemo(
    () => currencies.find((item) => item.code === currency) ?? null,
    [currencies, currency],
  );

  // Leave room for the due-date controls above the decimal keypad on short phones.
  const compact = useWindowDimensions().height < 780;
  const styles = useMemo(() => createStyles(theme.colors, compact), [theme.colors, compact]);
  const amountInputRef = useRef<TextInput>(null);
  const currencyReady = selectedCurrency !== null;
  const hasAppliedInitialMemberRef = useRef(false);
  const [showAndroidDatePicker, setShowAndroidDatePicker] = useState(false);
  const [showAndroidCurrencyMenu, setShowAndroidCurrencyMenu] = useState(false);

  useEffect(() => {
    if (
      !original &&
      currencies.length > 0 &&
      !currencies.some((item) => item.code === currency)
    ) {
      setCurrency(currencies[0].code);
    }
  }, [currencies, currency, original, setCurrency]);

  useEffect(() => {
    if (hasAppliedInitialMemberRef.current) {
      return;
    }

    hasAppliedInitialMemberRef.current = true;

    if (!original && typeof initialMemberId === "string" && initialMemberId.length > 0) {
      setMemberId(initialMemberId);
    }
  }, [initialMemberId, original, setMemberId]);

  useFocusEffect(
    useCallback(() => {
      if (!currencyReady) return;
      const frame = requestAnimationFrame(() => amountInputRef.current?.focus());

      return () => cancelAnimationFrame(frame);
    }, [currencyReady]),
  );

  function focusAmount() {
    requestAnimationFrame(() => amountInputRef.current?.focus());
  }

  function changeDirection(value: DebtDirection) {
    draft.setDirection(value);
    focusAmount();
  }

  function changeAmount(candidate: string) {
    const normalized = candidate.replace(",", ".");
    const decimalPlaces = selectedCurrency?.decimalPlaces ?? 0;
    const pattern =
      decimalPlaces === 0
        ? /^\d{0,30}$/
        : new RegExp(`^\\d{0,30}(?:\\.\\d{0,${decimalPlaces}})?$`);

    if (pattern.test(normalized)) {
      draft.setAmount(normalized);
    }
  }

  function changeCurrency(currencyCode: string) {
    setCurrency(currencyCode);
    setShowAndroidCurrencyMenu(false);
    focusAmount();
  }

  function toggleDueDate(enabled: boolean) {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);

    if (!enabled) {
      setShowAndroidDatePicker(false);
    } else if (draft.dueDate < startOfToday()) {
      draft.setDueDate(startOfToday());
    }

    draft.setHasDueDate(enabled);
    focusAmount();
  }

  function changeDate(value: Date) {
    draft.setDueDate(value);
    setShowAndroidDatePicker(false);
    focusAmount();
  }

  function dismissAndroidDatePicker() {
    setShowAndroidDatePicker(false);
    focusAmount();
  }

  function changeMember() {
    if (draft.isSaving) {
      return;
    }

    router.push({
      pathname: "/(main)/(modals)/debt/select-member",
      params: { from: "new-debt" },
    });
  }

  function cancel() {
    if (draft.isSaving) {
      return;
    }

    if (!original) draft.reset();
    router.dismiss();
  }

  function submit() {
    if (!draft.canSave || !selectedMember) return;
    if (!original) return void save();

    const fields = {
      memberId: draft.memberId,
      direction: draft.direction,
      money: createMoney(draft.amount, currency),
      title: draft.title,
      dueDate: draft.hasDueDate ? toDateString(draft.dueDate) : null,
    };
    if (sameTerms(original, fields)) return void save();
    const memberChanged = original.memberId !== draft.memberId;
    const pending = nextAgreementStatus(original, fields, !!selectedMember.linkedUserId) === "pending";
    const changes = [
      memberChanged && `Move this debt to ${selectedMember.displayName}.`,
      original.direction !== draft.direction &&
        (draft.direction === "you_owe" ? "You will owe them." : "They will owe you."),
      (original.money.amount !== fields.money.amount || original.money.currencyCode !== currency) &&
        `${formatMoney(original.money)} → ${formatMoney(fields.money)}`,
      original.dueDate !== fields.dueDate &&
        `Due date: ${original.dueDate ?? "None"} → ${fields.dueDate ?? "None"}`,
      original.agreementStatus === "pending" && "The previous request will be withdrawn.",
      pending && "Your ledger changes immediately. Shared changes require approval.",
    ];
    Alert.alert("Save debt changes?", changes.filter(Boolean).join("\n"), [
      { text: "Cancel", style: "cancel" },
      { text: "Save", onPress: () => void save() },
    ]);
  }

  async function save() {
    if (!draft.canSave) {
      return;
    }

    try {
      if (!await draft.save()) return;
      if (!original) draft.reset();
      router.dismiss();
    } catch (error) {
      console.error("Failed to save debt", error);
      Alert.alert(
        "Couldn’t save debt",
        error instanceof Error
          ? error.message
          : "Your debt wasn’t saved. Your entered details have been kept so you can try again.",
      );
    }
  }

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={toolbarIcons.close}
          accessibilityLabel="Cancel debt form"
          disabled={draft.isSaving}
          onPress={cancel}
        />
      </Stack.Toolbar>

      <Stack.Toolbar placement="right">
        {Platform.OS === "ios" ? (
          <Stack.Toolbar.Button
            accessibilityLabel={saveLabel}
            disabled={!draft.canSave || !selectedMember || !selectedCurrency}
            onPress={submit}
          >
            {draft.isSaving ? "Saving…" : original ? "Save" : "Create"}
          </Stack.Toolbar.Button>
        ) : (
          <Stack.Toolbar.Button
            icon={toolbarIcons.check}
            accessibilityLabel={saveLabel}
            disabled={!draft.canSave || !selectedMember || !selectedCurrency}
            onPress={submit}
          />
        )}
      </Stack.Toolbar>

      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <View style={styles.content}>
          <SegmentedControl
            value={draft.direction}
            options={DIRECTION_OPTIONS}
            onChange={changeDirection}
          />

          <View style={styles.memberSection}>
            {locked ? (
              <View style={{ alignItems: "center" }}>
                <Text style={{ ...textStyles.headline, color: theme.colors.text }}>
                  {selectedMember?.displayName}
                </Text>
                <Text style={{ ...textStyles.caption, color: theme.colors.secondaryText }}>
                  You can’t change who this approved debt is with.
                </Text>
              </View>
            ) : (
              <SelectedMemberCard
                memberName={selectedMember?.displayName ?? "Select Member"}
                onPress={changeMember}
              />
            )}
          </View>

          <View style={styles.titleRow}>
            <TextInput
              value={draft.title}
              onChangeText={draft.setTitle}
              onSubmitEditing={focusAmount}
              autoCapitalize="sentences"
              returnKeyType="next"
              placeholder="Debt name (optional)"
              placeholderTextColor={theme.colors.placeholder}
              selectionColor={theme.colors.controlTint}
              maxLength={original ? 120 : 80}
              editable={!draft.isSaving}
              style={styles.titleInput}
            />
          </View>

          <View style={styles.amountSection}>
            <View style={styles.amountRow}>
              <TextInput
                ref={amountInputRef}
                value={draft.amount}
                onChangeText={changeAmount}
                keyboardType="decimal-pad"
                inputMode="decimal"
                placeholder="0"
                placeholderTextColor={theme.colors.placeholder}
                selectionColor={theme.colors.controlTint}
                maxLength={39}
                editable={!draft.isSaving && currencyReady}
                style={styles.amountInput}
              />

              <View style={styles.currencyControl}>
                {Platform.OS === "android" ? (
                  <AndroidCurrencySelector
                    value={currency}
                    currencies={currencies}
                    expanded={showAndroidCurrencyMenu}
                    onExpandedChange={setShowAndroidCurrencyMenu}
                    onChange={changeCurrency}
                  />
                ) : (
                  <NativeThemeHost matchContents>
                    <Picker
                      selectedValue={currency}
                      onValueChange={(value) => changeCurrency(String(value))}
                    >
                      {currencies.map((item) => (
                        <Picker.Item
                          key={item.code}
                          label={`${item.code} — ${item.name}`}
                          value={item.code}
                        />
                      ))}
                    </Picker>
                  </NativeThemeHost>
                )}
              </View>
            </View>
          </View>

          <View style={styles.dueDateRow}>
            <Text style={styles.dueDateLabel}>Due date</Text>
            <View style={styles.dueDateActions}>
              {draft.hasDueDate && (
                <View style={styles.dateControl}>
                  {Platform.OS === "ios" ? (
                    <DateTimePicker
                      value={draft.dueDate}
                      mode="date"
                      display="compact"
                      minimumDate={draft.dueDate < startOfToday() ? draft.dueDate : startOfToday()}
                      accentColor={theme.colors.controlTint}
                      themeVariant={theme.scheme}
                      onValueChange={(_, value) => changeDate(value)}
                    />
                  ) : (
                    <NativeThemeHost matchContents>
                      <Button
                        variant="text"
                        label={formatDate(draft.dueDate)}
                        onPress={() => setShowAndroidDatePicker(true)}
                      />
                    </NativeThemeHost>
                  )}
                </View>
              )}

              <NativeThemeHost matchContents style={styles.switchHost}>
                <Switch value={draft.hasDueDate} onValueChange={toggleDueDate} />
              </NativeThemeHost>
            </View>
          </View>
        </View>

        {Platform.OS === "android" && showAndroidDatePicker && (
          <NativeThemeHost matchContents>
            <AndroidDatePickerDialog
              initialDate={draft.dueDate.toISOString()}
              selectableDates={{
                start: draft.dueDate < startOfToday() ? draft.dueDate : startOfToday(),
                end: LATEST_ALLOWED_DUE_DATE,
              }}
              color={theme.colors.controlTint}
              onDateSelected={changeDate}
              onDismissRequest={dismissAndroidDatePicker}
            />
          </NativeThemeHost>
        )}
      </KeyboardAvoidingView>
    </>
  );
}

type AndroidCurrencySelectorProps = {
  value: string;
  currencies: readonly Currency[];
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onChange: (currency: string) => void;
};

function AndroidCurrencySelector({
  value,
  currencies,
  expanded,
  onExpandedChange,
  onChange,
}: AndroidCurrencySelectorProps) {
  const theme = useAppTheme();

  return (
    <NativeThemeHost matchContents style={stylesStatic.androidCurrencyHost}>
      <DropdownMenu
        expanded={expanded}
        onDismissRequest={() => onExpandedChange(false)}
      >
        <DropdownMenu.Trigger>
          <AndroidTextButton
            colors={{ contentColor: theme.colors.controlTint }}
            onClick={() => onExpandedChange(true)}
          >
            <AndroidText>{value}</AndroidText>
          </AndroidTextButton>
        </DropdownMenu.Trigger>

        <DropdownMenu.Items>
          {currencies.map((item) => (
            <DropdownMenuItem
              key={item.code}
              onClick={() => onChange(item.code)}
            >
              <DropdownMenuItem.Text>
                <AndroidText>
                  {item.code} — {item.name}
                </AndroidText>
              </DropdownMenuItem.Text>
            </DropdownMenuItem>
          ))}
        </DropdownMenu.Items>
      </DropdownMenu>
    </NativeThemeHost>
  );
}

function createStyles(colors: ReturnType<typeof useAppTheme>["colors"], compact: boolean) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.appBackground,
    },
    content: {
      flex: 1,
      paddingHorizontal: 20,
      paddingTop: compact ? 8 : 18,
    },
    memberSection: {
      marginTop: compact ? 10 : 16,
    },
    titleRow: {
      height: compact ? 48 : 58,
      marginTop: compact ? 4 : 10,
      justifyContent: "center",
    },
    titleInput: {
      width: "100%",
      height: 48,
      paddingHorizontal: 0,
      paddingVertical: 0,
      ...textStyles.body,
      color: colors.text,
      textAlign: "center",
    },
    amountSection: {
      alignItems: "center",
      marginTop: compact ? 2 : 18,
    },
    amountRow: {
      height: compact ? 72 : 96,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
    },
    amountInput: {
      minWidth: 110,
      maxWidth: 250,
      height: compact ? 68 : 88,
      paddingHorizontal: 0,
      paddingVertical: 0,
      fontSize: compact ? 48 : 62,
      fontWeight: "400",
      color: colors.text,
      textAlign: "right",
      textAlignVertical: "center",
    },
    currencyControl: {
      marginLeft: 8,
      alignItems: "flex-start",
      justifyContent: "center",
    },
    dueDateRow: {
      height: compact ? 50 : 60,
      flexDirection: "row",
      alignItems: "center",
      marginTop: 4,
      paddingHorizontal: 4,
    },
    dueDateLabel: {
      flex: 1,
      ...textStyles.body,
      color: colors.text,
    },
    dueDateActions: {
      flexDirection: "row",
      alignItems: "center",
    },
    dateControl: {
      marginRight: 10,
    },
    switchHost: {
      justifyContent: "center",
    },
  });
}

const stylesStatic = StyleSheet.create({
  androidCurrencyHost: {
    alignSelf: "flex-start",
  },
});
