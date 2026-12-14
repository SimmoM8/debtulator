import { Image } from "expo-image";
import { StyleSheet } from "react-native";

export function AuthLogo() {
  return (
    <Image
      source={require("@/assets/brand/Debtulator-icon.png")}
      style={styles.icon}
      accessible={false}
    />
  );
}

const styles = StyleSheet.create({
  icon: {
    alignSelf: "center",
    width: 88,
    height: 88,
    borderRadius: 20,
  },
});
