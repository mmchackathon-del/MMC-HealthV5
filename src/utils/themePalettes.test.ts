import test from 'node:test';
import assert from 'node:assert/strict';
import { RED_WHITE_THEME, hexContrastRatio } from './themePalettes';

test('exposes a single permanent Red & White healthcare theme without dark or alternate presets', () => {
  assert.equal(RED_WHITE_THEME.id, 'red-white-healthcare');
  assert.equal(RED_WHITE_THEME.colors.surface, '#FFFFFF');
  assert.equal(RED_WHITE_THEME.colors.brand, '#B91C1C');
  assert.equal(RED_WHITE_THEME.colors.onBrand, '#FFFFFF');
  assert.equal(RED_WHITE_THEME.colors.success, '#166534');
});

test('permanent Red & White theme passes WCAG 2.2 AA contrast ratios (>= 4.5:1) across all semantic pairs', () => {
  const c = RED_WHITE_THEME.colors;
  const checks: Array<[string, string, string]> = [
    ['ink on canvas', c.ink, c.canvas],
    ['ink on surface', c.ink, c.surface],
    ['ink on surfaceSubtle', c.ink, c.surfaceSubtle],
    ['inkSecondary on canvas', c.inkSecondary, c.canvas],
    ['inkSecondary on surface', c.inkSecondary, c.surface],
    ['inkMuted on canvas', c.inkMuted, c.canvas],
    ['inkMuted on surface', c.inkMuted, c.surface],
    ['onBrand on brand', c.onBrand, c.brand],
    ['onTeal on teal', c.onTeal, c.teal],
    ['onAccent on accent', c.onAccent, c.accent],
    ['onEmergency on emergency', c.onEmergency, c.emergency],
    ['brand on surface', c.brand, c.surface],
    ['brandStrong on brandSoft', c.brandStrong, c.brandSoft],
    ['teal on surface', c.teal, c.surface],
    ['accentText on surface', c.accentText, c.surface],
    ['accentText on accentSoft', c.accentText, c.accentSoft],
    ['success on surface', c.success, c.surface],
    ['success on successSoft', c.success, c.successSoft],
    ['warning on surface', c.warning, c.surface],
    ['warning on warningSoft', c.warning, c.warningSoft],
    ['emergency on surface', c.emergency, c.surface],
    ['emergency on emergencySoft', c.emergency, c.emergencySoft],
  ];

  for (const [label, fg, bg] of checks) {
    const ratio = hexContrastRatio(fg, bg);
    assert.ok(
      ratio >= 4.5,
      `Red & White theme failed WCAG AA for "${label}": ${fg} on ${bg} = ${ratio.toFixed(2)}:1`
    );
  }
});
