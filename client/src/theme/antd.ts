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
        headerBg: colors.primaryLight,
        headerColor: colors.text,
        rowHoverBg: colors.primaryBg,
        borderColor: colors.borderLight,
        colorBgContainer: colors.bgElevated,
      },
      Tag: {
        borderRadiusSM: theme.radius.sm,
        defaultBg: colors.accentBg,
        defaultColor: colors.textSecondary,
      },
      Spin: {
        colorPrimary: colors.primary,
      },
    },
  };
}

/** Ant Design theme derived from shared theme tokens — no hardcoded values */
export const antdTheme: ThemeConfig = getAntdTheme("light");
