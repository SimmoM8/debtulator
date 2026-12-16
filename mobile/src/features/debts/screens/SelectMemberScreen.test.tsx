import { beforeEach, expect, it, jest } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";

import { SelectMemberScreen } from "./SelectMemberScreen";

const mockSetMemberId = jest.fn();

jest.mock("expo-router", () => ({
  router: { replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: jest.fn(),
  Stack: {
    Toolbar: Object.assign(() => null, { Button: () => null }),
    Screen: { BackButton: () => null },
    SearchBar: () => null,
  },
}));

jest.mock("@/src/components/navigation/toolbarIcons", () => ({ toolbarIcons: {} }));
jest.mock("@/src/theme", () => ({
  ...jest.requireActual<object>("@/src/theme/textStyles"),
  ...jest.requireActual<object>("@/src/theme/spacing"),
  ...jest.requireActual<object>("@/src/theme/componentTokens"),
  useAppTheme: () => ({ colors: {} }),
}));
jest.mock("@/src/features/debts/state/DebtFormProvider", () => ({
  useDebtForm: () => ({ setMemberId: mockSetMemberId }),
}));
jest.mock("@/src/features/members/hooks/useMembers", () => ({
  useMembers: () => ({
    loading: false,
    error: null,
    data: [
      { id: "local", displayName: "Alex", linkedUserId: null },
      { id: "linked", displayName: "Sam", linkedUserId: "other-user" },
    ],
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

it("opens the new debt form with the selected member", () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  render(<SelectMemberScreen />);

  fireEvent.press(screen.getByRole("button", { name: /Alex/ }));

  expect(mockSetMemberId).toHaveBeenCalledWith("local");
  expect(router.replace).toHaveBeenCalledWith("/(main)/(modals)/debt/new");
  expect(router.back).not.toHaveBeenCalled();
});

it("returns to the existing draft when switching to a linked member", () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ from: "new-debt" });
  render(<SelectMemberScreen />);

  fireEvent.press(screen.getByRole("button", { name: /Sam/ }));

  expect(mockSetMemberId).toHaveBeenCalledWith("linked");
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});
