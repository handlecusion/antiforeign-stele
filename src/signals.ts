export const webdriverHeader = "x-stele-webdriver";
export const browserUseHeader = "x-stele-browser-use";
export const clickHeader = "x-stele-automated-click";
export const centerHeader = "x-stele-repeated-center";
export const fillHeader = "x-stele-keyless-fill";
export const inputHeader = "x-stele-direct-input";
export const sdkHeader = "x-stele-sdk";
// Wire protocol version. It changes only when the meaning of the headers changes.
export const sdkProtocol = "1";
export const requestHeaders = Object.freeze([
  sdkHeader, webdriverHeader, browserUseHeader, clickHeader, centerHeader, fillHeader, inputHeader,
]);

export type Activity = "unknown" | "manual-like" | "suspicious" | "likely-automated";

// Product names, WebDriver and headless mode describe the environment.
// Neither a browser name nor a quiet page identifies the current operator.
export function classifyActivity(hints: {
  browserUse: boolean;
  automatedClick: boolean;
  keylessFill: boolean;
  repeatedCenter: boolean;
  directInput: boolean;
}): Activity {
  const { browserUse, automatedClick, keylessFill, repeatedCenter, directInput } = hints;
  // Two click heuristics can describe the very same click sequence.
  if ((automatedClick && keylessFill) || (browserUse && (automatedClick || keylessFill))) {
    return "likely-automated";
  }
  if (automatedClick || keylessFill || repeatedCenter) return "suspicious";
  return directInput ? "manual-like" : "unknown";
}

export function isHeadless(userAgent: string): boolean {
  return /(?:^|[\s(,;])HeadlessChrome(?=$|[\s/),;])/i.test(userAgent);
}
