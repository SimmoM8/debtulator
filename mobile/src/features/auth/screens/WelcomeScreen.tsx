import { Image } from "expo-image";
import { router } from "expo-router";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppButton } from "@/src/components/controls";
import { SplitBackgroundScreen } from "@/src/components/layout";
import { spacing, textStyles, useAppTheme } from "@/src/theme";

const ACTION_PANEL_HEIGHT = 176;

export function WelcomeScreen() {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  const heroMinHeight = Math.max(
    height - ACTION_PANEL_HEIGHT - insets.bottom,
    440,
  );

  return (
    <SplitBackgroundScreen
      includeHeaderInset={false}
      hero={
        <View
          style={[
            styles.hero,
            {
              minHeight: heroMinHeight,
            },
          ]}
        >
          <Image
            source={require("@/assets/images/debtulator_stone_flow_4096.png")}
            contentFit="contain"
            contentPosition="bottom"
            pointerEvents="none"
            style={styles.feature}
          />

          <View
            style={[
              styles.heroContent,
              {
                paddingTop: insets.top + spacing.lg,
              },
            ]}
          >
            <View style={styles.brand}>
              <Image
                source={require("@/assets/brand/Debtulator-logo.png")}
                contentFit="contain"
                accessible={false}
                style={styles.logo}
              />

              <Text
                style={[
                  styles.brandName,
                  {
                    color: theme.colors.onHeroBackground,
                  },
                ]}
              >
                Debtulator
              </Text>
            </View>

            <View style={styles.copy}>
              <Text
                style={[
                  styles.title,
                  {
                    color: theme.colors.onHeroBackground,
                  },
                ]}
              >
                Less confusion.{"\n"}More freedom.
              </Text>

              <Text
                style={[
                  styles.subtitle,
                  {
                    color: theme.colors.onBrandMuted,
                  },
                ]}
              >
                Track debts, split costs, and focus on what really matters.
              </Text>
            </View>
          </View>
        </View>
      }
    >
      <View style={styles.actions}>
        <View style={styles.actionsContent}>
          <AppButton
            label="Sign in"
            onPress={() => {
              router.push("/(auth)/sign-in");
            }}
          />

          <AppButton
            label="Create account"
            variant="secondary"
            onPress={() => {
              router.push("/(auth)/create-account");
            }}
          />
        </View>
      </View>
    </SplitBackgroundScreen>
  );
}

const styles = StyleSheet.create({
  hero: {
    width: "100%",
    overflow: "hidden",
  },
  feature: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  heroContent: {
    flex: 1,
    alignItems: "center",
    zIndex: 1,
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  logo: {
    width: 48,
    height: 25,
  },
  brandName: {
    ...textStyles.headline,
  },
  copy: {
    width: "100%",
    maxWidth: 420,
    alignItems: "center",
    marginTop: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  title: {
    ...textStyles.largeTitle,
    textAlign: "center",
  },
  subtitle: {
    ...textStyles.body,
    maxWidth: 340,
    marginTop: spacing.md,
    textAlign: "center",
    lineHeight: 24,
  },
  actions: {
    width: "100%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  actionsContent: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    gap: spacing.md,
  },
});
