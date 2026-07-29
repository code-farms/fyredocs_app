/**
 * Dummy route backing the tab bar's center Scan slot. It exists only so the
 * tab bar has a fifth slot to hang ScanTabButton on — the button pushes the
 * /scanner stack and never lets this screen focus, so nothing renders here.
 * (Do NOT set href: null on this tab: that removes the slot entirely.)
 */
export default function ScanTab() {
  return null;
}
