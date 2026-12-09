import type { ThemeConfig } from "antd";
import { theme as antdThemeLib } from "antd";
import { theme, lightColors, darkColors, type ThemeMode } from "./theme";

/** Build Ant Design theme config for a given mode */
export function getAntdTheme(mode: ThemeMode): ThemeConfig {
  const colors = mode === "dark" ? darkColors : lightColors;

  return {
    algorithm:
      mode === "dark"
        ? antdThemeLib.darkAlgorithm
        : antdThemeLib.defaultAlgorithm,
    token: {
      colorPrimary: colors.primary,
      colorInfo: colors.primary,
      colorLink: colors.primary,
      colorSuccess: colors.success,
      colorWarning: colors.accent,
      colorBgLayout: colors.bg,
      colorBgContainer: colors.bgElevated,
      colorBgElevated: colors.bgElevated,
      colorBorder: colors.border,
      colorBorderSecondary: colors.borderLight,
      colorText: colors.text,
      colorTextSecondary: colors.textSecondary,
      colorTextTertiary: colors.textTertiary,
      borderRadius: theme.radius.md,
      fontFamily: theme.fontFamily.sans,
      controlHeight: 40,
      controlHeightSM: 32,
      fontSize: 13,
      ...(mode === "dark" && {
        colorBgContainer: darkColors.bgElevated,
        colorBgElevated: darkColors.bgElevated,
        colorBgLayout: darkColors.bg,
        colorBorder: darkColors.border,
        colorBorderSecondary: darkColors.borderLight,
        colorText: darkColors.text,
        colorTextSecondary: darkColors.textSecondary,
        colorTextTertiary: darkColors.textTertiary,
      }),
    },
    components: {
      Button: {
        primaryShadow: "none",
        controlHeight: 40,
        borderRadius: theme.radius.md,
        defaultBorderColor: colors.border,
        defaultColor: colors.text,
        defaultHoverColor: colors.primary,
        defaultHoverBorderColor: colors.primary,
      },
      Card: {
        borderRadiusLG: theme.radius.lg,
        colorBorderSecondary: colors.borderLight,
      },
      Input: {
        activeBorderColor: colors.primary,
        hoverBorderColor: colors.primary,
        activeShadow: `0 0 0 3px ${colors.primaryBg}`,
      },
      Select: {
        activeBorderColor: colors.primary,
        hoverBorderColor: colors.primary,
        optionSelectedBg: colors.primaryBg,
      },
      Modal: {
        borderRadiusLG: theme.radius.lg,
      },
      Drawer: {
        colorBgElevated: colors.bgElevated,
      },
      Table: {
        // Use opaque equivalents for header & hover so fixed/sticky columns
        // don't show transparent bleed-through on scroll.
        headerBg: colors.primaryBgSolid,
        headerColor: colors.textTertiary,
        headerSplitColor: "transparent",
        headerBorderRadius: 0,
        cellPaddingBlock: 14,
        cellPaddingInline: 16,
        cellPaddingBlockSM: 10,
        cellPaddingInlineSM: 12,
        rowHoverBg: colors.primaryBgSolid,
        rowExpandedBg: colors.surfaceMuted,
        borderColor: colors.borderLight,
        colorBgContainer: colors.bgElevated,
      },
      Tag: {
        borderRadiusSM: 6,
        defaultBg: colors.surfaceMuted,
        defaultColor: colors.textSecondary,
      },
      Switch: {
        colorPrimary: colors.primary,
        colorPrimaryHover: colors.primaryHover,
      },
      Spin: {
        colorPrimary: colors.primary,
      },
      Pagination: {
        colorPrimary: colors.primary,
        colorPrimaryHover: colors.primaryHover,
        colorText: colors.textSecondary,
        colorTextDisabled: colors.textTertiary,
        colorBgTextHover: colors.primaryBg,
        colorBgTextActive: colors.primaryBg,
        colorBorder: colors.border,
        itemActiveBg: colors.primaryLight,
        itemBg: "transparent",
        borderRadius: theme.radius.sm,
      },
    },
  };
}

/** Ant Design theme derived from shared theme tokens — no hardcoded values */
export const antdTheme: ThemeConfig = getAntdTheme("light");
