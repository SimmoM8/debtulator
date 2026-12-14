import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { DatePickerDialog } from "@expo/ui/jetpack-compose";
import { useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";

import { formatDate, startOfToday } from "@/src/lib/dates";
import { NativeThemeHost, textStyles, useAppTheme } from "@/src/theme";

export function PaymentDate({ date, onChange }: { date: Date; onChange: (date: Date) => void }) {
  const { colors, scheme } = useAppTheme();
  const [picker, setPicker] = useState(false);
  return (
    <>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ ...textStyles.body, color: colors.text }}>Paid on</Text>
          {Platform.OS === "ios" ? (
            <DateTimePicker value={date} mode="date" display="compact" maximumDate={startOfToday()}
              accentColor={colors.controlTint} themeVariant={scheme} onValueChange={(_, value) => onChange(value)} />
          ) : (
            <Pressable onPress={() => setPicker(true)} accessibilityRole="button">
              <Text style={{ ...textStyles.body, color: colors.controlTint }}>{formatDate(date)}</Text>
            </Pressable>
          )}
        </View>
        {picker && (
          <NativeThemeHost matchContents>
            <DatePickerDialog initialDate={date.toISOString()} selectableDates={{ end: startOfToday() }}
              color={colors.controlTint} onDateSelected={value => { onChange(value); setPicker(false); }}
              onDismissRequest={() => setPicker(false)} />
          </NativeThemeHost>
        )}
    </>
  );
}
