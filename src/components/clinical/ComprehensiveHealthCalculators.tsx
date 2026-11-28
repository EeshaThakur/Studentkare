import React, { useState } from 'react';
import { Platform, View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { useTheme } from '../../theme/tokens/theme';
import { BodyMetricsCalculator, calcError } from './BodyMetricsCalculator';
import { parseCalculatorNumber } from './parseCalculatorNumber';
import {
  calculateSleepMetrics,
  calculateCardioMetrics,
  calculateVisionErgonomics,
  calculateHydration,
} from '../../core/clinical';
import type { BloodPressureCategory, EyeStrainRisk, SleepEfficiencyBand } from '../../core/clinical';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { Icon, type SkIconName } from '@/design-system/icons';
import { SERVICE_HUES, type ServiceHue } from '@/design-system/m2/servicePalette';
import { color } from '@/design-system/theme';

type HealthToolTab = 'BODY_BMI' | 'SLEEP' | 'CARDIO' | 'VISION' | 'HYDRATION';

/*
 * Each calculator describes its band in its own plain words. The core library's
 * labels ("Stage 2 Hypertension", "Asthenopia", "Polysomnography") read as a
 * diagnosis from a single number typed into a form, which no calculator can make.
 */
const SLEEP_LABEL: Record<SleepEfficiencyBand, MessageKey> = {
  optimal: 'assist.calc.sleep.band.optimal',
  borderline: 'assist.calc.sleep.band.borderline',
  fragmented: 'assist.calc.sleep.band.fragmented',
};
const SLEEP_CONTEXT: Record<SleepEfficiencyBand, MessageKey> = {
  optimal: 'assist.calc.sleep.ctx.optimal',
  borderline: 'assist.calc.sleep.ctx.borderline',
  fragmented: 'assist.calc.sleep.ctx.fragmented',
};
const BP_LABEL: Record<BloodPressureCategory, MessageKey> = {
  hypotensive: 'assist.calc.bp.band.low',
  optimal: 'assist.calc.bp.band.usual',
  elevated: 'assist.calc.bp.band.slightlyHigh',
  stage1: 'assist.calc.bp.band.high',
  stage2: 'assist.calc.bp.band.veryHigh',
};
const BP_CONTEXT: Record<BloodPressureCategory, MessageKey> = {
  hypotensive: 'assist.calc.bp.ctx.low',
  optimal: 'assist.calc.bp.ctx.usual',
  elevated: 'assist.calc.bp.ctx.slightlyHigh',
  stage1: 'assist.calc.bp.ctx.high',
  stage2: 'assist.calc.bp.ctx.veryHigh',
};
/** Zone names and purposes, in the order the core library returns them. */
const ZONES: readonly { name: MessageKey; purpose: MessageKey }[] = [
  { name: 'assist.calc.zone.1', purpose: 'assist.calc.zone.1Body' },
  { name: 'assist.calc.zone.2', purpose: 'assist.calc.zone.2Body' },
  { name: 'assist.calc.zone.3', purpose: 'assist.calc.zone.3Body' },
  { name: 'assist.calc.zone.4', purpose: 'assist.calc.zone.4Body' },
];
const EYE_LABEL: Record<EyeStrainRisk, MessageKey> = {
  low: 'assist.calc.eyes.band.low',
  moderate: 'assist.calc.eyes.band.moderate',
  high: 'assist.calc.eyes.band.high',
};
const EYE_CONTEXT: Record<EyeStrainRisk, MessageKey> = {
  low: 'assist.calc.eyes.ctx.low',
  moderate: 'assist.calc.eyes.ctx.moderate',
  high: 'assist.calc.eyes.ctx.high',
};

/** `?tool=` names used by links into the calculators (the home page slides). */
const TOOL_TABS: Record<string, HealthToolTab> = {
  body: 'BODY_BMI',
  sleep: 'SLEEP',
  vitals: 'CARDIO',
  vision: 'VISION',
  hydration: 'HYDRATION',
};

/** The tab a link asked for (`/calculators?tool=hydration`); Body and BMI when it names none. */
export function toolTabFromSearch(search: string): HealthToolTab {
  return tabForTool(new URLSearchParams(search).get('tool')) ?? 'BODY_BMI';
}

function tabForTool(tool: string | null | undefined): HealthToolTab | undefined {
  const key = tool?.toLowerCase();
  return key && Object.prototype.hasOwnProperty.call(TOOL_TABS, key) ? TOOL_TABS[key] : undefined;
}

/** Each tool: its tab, the line under it in the list, its icon (design/icons manifest) and its colour. */
const TOOLS: readonly { id: HealthToolTab; label: MessageKey; sub: MessageKey; icon: SkIconName; hue: ServiceHue }[] = [
  { id: 'BODY_BMI', label: 'assist.calc.tab.body', sub: 'assist.calc.bmi.title', icon: 'user', hue: 'orange' },
  { id: 'SLEEP', label: 'assist.calc.tab.sleep', sub: 'assist.calc.sleep.subtitle', icon: 'moon', hue: 'indigo' },
  { id: 'CARDIO', label: 'assist.calc.tab.cardio', sub: 'assist.calc.bp.subtitle', icon: 'heart-pulse', hue: 'rose' },
  { id: 'VISION', label: 'assist.calc.tab.vision', sub: 'assist.calc.eyes.subtitle', icon: 'eye', hue: 'teal' },
  { id: 'HYDRATION', label: 'assist.calc.tab.hydration', sub: 'assist.calc.fluid.subtitle', icon: 'droplet', hue: 'blue' },
];

/** Widths of the widget itself (not the window): three columns, or inputs beside the answer, or stacked. */
const THREE_COLUMNS_FROM = 980;
const SIDE_BY_SIDE_FROM = 620;
const blank = (...values: string[]) => values.every((value) => !value.trim());

export function ComprehensiveHealthCalculators({ initialTool }: { /** The tool to open on (the phone app passes it; the web reads `?tool=`). */ initialTool?: string } = {}): React.ReactElement {
  const { tokens } = useTheme();
  const [width, setWidth] = useState(0);
  const wide = width >= THREE_COLUMNS_FROM;
  const beside = width >= SIDE_BY_SIDE_FROM;
  /** Phone width: a single-column list, then one calculator per screen with a back arrow. */
  const narrow = width > 0 && width < SIDE_BY_SIDE_FROM;
  const t = useT();
  const [opened, setOpened] = useState<boolean>(() => {
    if (tabForTool(initialTool)) return true;
    return Platform.OS === 'web' && typeof window !== 'undefined' && tabForTool(new URLSearchParams(window.location.search).get('tool')) !== undefined;
  });
  const [activeTab, setActiveTab] = useState<HealthToolTab>(() => {
    const explicitTab = tabForTool(initialTool);
    if (explicitTab) return explicitTab;
    return Platform.OS === 'web' && typeof window !== 'undefined'
      ? toolTabFromSearch(window.location.search)
      : 'BODY_BMI';
  });

  // Sleep State
  const [bedHours, setBedHours] = useState('');
  const [sleepHours, setSleepHours] = useState('');

  // Cardio State
  const [sbpStr, setSbpStr] = useState('');
  const [dbpStr, setDbpStr] = useState('');
  const [hrStr, setHrStr] = useState('');
  const [cardioAgeStr, setCardioAgeStr] = useState('');

  // Vision State
  const [screenHoursStr, setScreenHoursStr] = useState('');
  const [breakMinsStr, setBreakMinsStr] = useState('');
  const [hasDryEyes, setHasDryEyes] = useState(false);

  // Hydration State
  const [hydroWeightStr, setHydroWeightStr] = useState('');
  const [activityMinsStr, setActivityMinsStr] = useState('');
  const [isHotClimate, setIsHotClimate] = useState(false);

  const sleepReport = calculateSleepMetrics({
    timeInBedMinutes: (parseCalculatorNumber(bedHours) ?? Number.NaN) * 60,
    totalSleepMinutes: (parseCalculatorNumber(sleepHours) ?? Number.NaN) * 60,
  });

  const cardioReport = calculateCardioMetrics({
    systolicBp: parseCalculatorNumber(sbpStr) ?? Number.NaN,
    diastolicBp: parseCalculatorNumber(dbpStr) ?? Number.NaN,
    restingHeartRateBpm: parseCalculatorNumber(hrStr),
    ageYears: parseCalculatorNumber(cardioAgeStr),
  });

  const visionReport = calculateVisionErgonomics({
    dailyScreenHours: parseCalculatorNumber(screenHoursStr) ?? Number.NaN,
    breakIntervalMinutes: parseCalculatorNumber(breakMinsStr) ?? Number.NaN,
    hasDryEyesOrBlur: hasDryEyes,
  });

  const hydrationReport = calculateHydration({
    weightKg: parseCalculatorNumber(hydroWeightStr) ?? Number.NaN,
    activityMinutesDaily: parseCalculatorNumber(activityMinsStr) ?? Number.NaN,
    isHotClimate,
  });

  const tool = TOOLS.find((entry) => entry.id === activeTab) ?? TOOLS[0];
  const hue = SERVICE_HUES[tool.hue];
  const onHero = color.onHero;
  const inputStyle = [styles.textInput, { borderColor: tokens.rule, color: tokens.text, backgroundColor: tokens.surface }];
  const sleepDebtHours = Math.round(((sleepReport.sleepDebtMinutes ?? 0) / 60) * 10) / 10;

  const field = (label: MessageKey, spoken: MessageKey, value: string, onChange: (next: string) => void, pad: 'decimal-pad' | 'number-pad') => (
    <View style={styles.inputCol}>
      <Text style={[styles.inputLabel, { color: tokens.text2 }]}>{t(label)}</Text>
      <TextInput style={inputStyle} value={value} onChangeText={onChange} keyboardType={pad} accessibilityLabel={t(spoken)} />
    </View>
  );
  const toggle = (label: MessageKey, spoken: MessageKey, on: boolean, flip: () => void, onText: MessageKey, offText: MessageKey) => (
    <View style={styles.inputCol}>
      <Text style={[styles.inputLabel, { color: tokens.text2 }]}>{t(label)}</Text>
      <TouchableOpacity
        style={[styles.toggleBtn, on ? { backgroundColor: hue.soft, borderColor: hue.ink } : { backgroundColor: tokens.surface, borderColor: tokens.rule }]}
        onPress={flip}
        accessibilityRole="switch"
        aria-checked={on}
        accessibilityLabel={t(spoken)}
      >
        <Text style={[styles.toggleBtnText, { color: on ? hue.ink : tokens.text }]}>{t(on ? onText : offText)}</Text>
      </TouchableOpacity>
    </View>
  );
  const errorBox = (raw: string | undefined) => (
    <View style={[styles.alertBox, { backgroundColor: tokens.attentionBg, borderColor: tokens.attention }]}>
      <Icon name="alert-triangle" size={16} color={tokens.attention} />
      <Text style={[styles.alertText, { color: tokens.attention }]} accessibilityRole="alert">{calcError(t, raw)}</Text>
    </View>
  );
  /** The inputs card: title, fields, and an error only once something has been typed. */
  const inputsCard = (title: MessageKey, subtitle: MessageKey, fields: React.ReactNode, nothingTyped: boolean, valid: boolean, error: string | undefined, extra?: React.ReactNode) => (
    <View style={[styles.card, { backgroundColor: tokens.surface, borderColor: tokens.rule }]}>
      <Text style={[styles.title, { color: tokens.text }]}>{t(title)}</Text>
      <Text style={[styles.subtitle, { color: tokens.text2 }]}>{t(subtitle)}</Text>
      <View style={styles.inputsGrid}>{fields}</View>
      {!nothingTyped && !valid && errorBox(error)}
      {extra}
    </View>
  );
  /** The answer panel: always there, so the person sees what they will get; a hint until the numbers are valid. */
  const answer = (label: MessageKey, ready: boolean, value: React.ReactNode, chip: string | null, context: string | null, more?: React.ReactNode) => (
    <View style={[styles.answer, beside && styles.answerWide, { backgroundColor: hue.deep }]} testID="calc-answer">
      <View style={[styles.answerBlob, { backgroundColor: hue.light }]} />
      <Text style={[styles.metricLabel, { color: onHero }]}>{t(label)}</Text>
      {ready ? (
        <>
          <Text style={[styles.bigVal, { color: onHero }]}>{value}</Text>
          {chip ? (
            <View style={[styles.chip, { borderColor: onHero }]}>
              <Text style={[styles.chipText, { color: onHero }]}>{chip}</Text>
            </View>
          ) : null}
          {context ? <Text style={[styles.contextNote, { color: onHero }]}>{context}</Text> : null}
          {more}
        </>
      ) : (
        <View style={styles.answerEmpty}>
          <Icon name={tool.icon} size={28} color={onHero} />
          <Text style={[styles.contextNote, { color: onHero }]}>{t('assist.calc.empty')}</Text>
        </View>
      )}
    </View>
  );

  const sleepReady = Boolean(sleepReport.isPhysiologicallyValid && sleepReport.efficiencyBand);
  const cardioReady = Boolean(cardioReport.bpCategory);
  const visionReady = Boolean(visionReport.isPhysiologicallyValid && visionReport.riskBand);
  const hydrationReady = Boolean(hydrationReport.isPhysiologicallyValid);

  return (
    <View style={styles.wrapper} onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
      <View style={[styles.frame, wide && styles.frameWide]}>
        {/* Phone: back to the list */}
        {narrow && opened ? (
          <TouchableOpacity style={styles.backRow} onPress={() => setOpened(false)} accessibilityRole="button" accessibilityLabel={t('common.back')}>
            <Icon name="arrow-left" size={20} color={tokens.text} />
            <Text style={[styles.railLabel, { color: tokens.text }]}>{t(tool.label)}</Text>
          </TouchableOpacity>
        ) : null}

        {/* Phone: one row per calculator, full width */}
        {narrow && !opened ? (
          <View style={styles.list}>
            {TOOLS.map((entry) => {
              const entryHue = SERVICE_HUES[entry.hue];
              return (
                <TouchableOpacity
                  key={entry.id}
                  style={[styles.listRow, { backgroundColor: tokens.surface, borderColor: tokens.surface2 }]}
                  onPress={() => { setActiveTab(entry.id); setOpened(true); }}
                  accessibilityRole="button"
                  accessibilityLabel={t(entry.label)}
                >
                  <View style={[styles.orb, { backgroundColor: entryHue.deep }]}>
                    <Icon name={entry.icon} size={20} color={onHero} />
                  </View>
                  <View style={styles.railText}>
                    <Text style={[styles.railLabel, { color: tokens.text }]}>{t(entry.label)}</Text>
                    <Text style={[styles.railSub, { color: tokens.text2 }]} numberOfLines={2}>{t(entry.sub)}</Text>
                  </View>
                  <Icon name="chevron-right" size={20} color={tokens.text2} />
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {/* The tool list */}
        {!narrow ? <View style={[styles.rail, wide && styles.railWide, { backgroundColor: tokens.surface2 }]} accessibilityRole="tablist">
          {TOOLS.map((entry) => {
            const isActive = activeTab === entry.id;
            const entryHue = SERVICE_HUES[entry.hue];
            return (
              <TouchableOpacity
                key={entry.id}
                style={[
                  styles.railBtn,
                  wide && styles.railBtnWide,
                  isActive ? { backgroundColor: tokens.surface, borderColor: entryHue.ink } : { borderColor: 'transparent' },
                ]}
                onPress={() => setActiveTab(entry.id)}
                accessibilityRole="tab"
                aria-selected={isActive}
                accessibilityLabel={t(entry.label)}
              >
                <View style={[styles.orb, { backgroundColor: entryHue.deep }]}>
                  <Icon name={entry.icon} size={20} color={onHero} />
                </View>
                <View style={styles.railText}>
                  <Text style={[styles.railLabel, { color: tokens.text }]}>{t(entry.label)}</Text>
                  {wide ? <Text style={[styles.railSub, { color: tokens.text2 }]} numberOfLines={2}>{t(entry.sub)}</Text> : null}
                </View>
              </TouchableOpacity>
            );
          })}
        </View> : null}

        {/* The chosen tool */}
        {narrow && !opened ? null : <View style={styles.stage}>
          {activeTab === 'BODY_BMI' && <BodyMetricsCalculator />}

          {activeTab === 'SLEEP' && (
            <View style={[styles.pair, beside && styles.pairWide]}>
              {inputsCard('assist.calc.sleep.title', 'assist.calc.sleep.subtitle', (
                <>
                  {field('assist.calc.sleep.bed', 'assist.calc.sleep.bed', bedHours, setBedHours, 'decimal-pad')}
                  {field('assist.calc.sleep.asleep', 'assist.calc.sleep.asleep', sleepHours, setSleepHours, 'decimal-pad')}
                </>
              ), blank(bedHours, sleepHours), sleepReady, sleepReport.validationError)}
              {answer(
                'assist.calc.sleep.label',
                sleepReady,
                `${sleepReport.sleepEfficiencyPct}%`,
                sleepReport.efficiencyBand ? t(SLEEP_LABEL[sleepReport.efficiencyBand]) : null,
                sleepReport.efficiencyBand ? t(SLEEP_CONTEXT[sleepReport.efficiencyBand]) : null,
                <View style={[styles.subPanel, { borderColor: onHero }]}>
                  <Text style={[styles.miniTitle, { color: onHero }]}>{t('assist.calc.sleep.short')}</Text>
                  <Text style={[styles.miniVal, { color: onHero }]}>
                    {sleepDebtHours > 0 ? t('assist.calc.sleep.shortBy', { hours: sleepDebtHours }) : t('assist.calc.sleep.notShort')}
                  </Text>
                  <Text style={[styles.microText, { color: onHero }]}>{t('assist.calc.sleep.shortNote')}</Text>
                </View>,
              )}
            </View>
          )}

          {activeTab === 'CARDIO' && (
            <View style={[styles.pair, beside && styles.pairWide]}>
              {inputsCard('assist.calc.bp.title', 'assist.calc.bp.subtitle', (
                <>
                  {field('assist.calc.bp.systolic', 'assist.calc.bp.systolicSpoken', sbpStr, setSbpStr, 'number-pad')}
                  {field('assist.calc.bp.diastolic', 'assist.calc.bp.diastolicSpoken', dbpStr, setDbpStr, 'number-pad')}
                  {field('assist.calc.bp.heartRate', 'assist.calc.bp.heartRateSpoken', hrStr, setHrStr, 'number-pad')}
                  {field('assist.calc.age', 'assist.calc.ageSpoken', cardioAgeStr, setCardioAgeStr, 'number-pad')}
                </>
              ), blank(sbpStr, dbpStr, hrStr, cardioAgeStr), cardioReport.isPhysiologicallyValid, cardioReport.validationError,
              cardioReport.heartRateZones?.length ? (
                <View>
                  <Text style={[styles.sectionSubtitle, { color: tokens.text }]}>{t('assist.calc.zone.heading', { age: cardioAgeStr })}</Text>
                  <View style={styles.zonesGrid}>
                    {cardioReport.heartRateZones.map((z, index) => {
                      const words = ZONES[index];
                      return (
                        <View key={z.name} style={[styles.zoneItem, { backgroundColor: tokens.canvas, borderColor: tokens.rule }]}>
                          <Text style={[styles.zoneName, { color: tokens.text }]}>{words ? t(words.name) : z.name}</Text>
                          <Text style={[styles.zoneBpm, { color: hue.ink }]}>{z.bpmRange.min} – {z.bpmRange.max} bpm</Text>
                          <Text style={[styles.microText, { color: tokens.text3 }]}>{words ? t(words.purpose) : z.purpose}</Text>
                        </View>
                      );
                    })}
                  </View>
                  <Text style={[styles.microText, { color: tokens.text3 }]}>{t('assist.calc.zone.note')}</Text>
                </View>
              ) : null)}
              {answer(
                'assist.calc.bp.label',
                cardioReady,
                <>{cardioReport.meanArterialPressureMmHg} <Text style={styles.unit}>mmHg</Text></>,
                cardioReport.bpCategory ? t(BP_LABEL[cardioReport.bpCategory]) : null,
                cardioReport.bpCategory
                  ? `${t(BP_CONTEXT[cardioReport.bpCategory])} ${t('assist.calc.bp.pulsePressure', { value: cardioReport.pulsePressureMmHg ?? '' })}`
                  : null,
              )}
            </View>
          )}

          {activeTab === 'VISION' && (
            <View style={[styles.pair, beside && styles.pairWide]}>
              {inputsCard('assist.calc.eyes.title', 'assist.calc.eyes.subtitle', (
                <>
                  {field('assist.calc.eyes.screenHours', 'assist.calc.eyes.screenHours', screenHoursStr, setScreenHoursStr, 'decimal-pad')}
                  {field('assist.calc.eyes.breaks', 'assist.calc.eyes.breaks', breakMinsStr, setBreakMinsStr, 'number-pad')}
                  {toggle('assist.calc.eyes.symptoms', 'assist.calc.eyes.symptomsSpoken', hasDryEyes, () => setHasDryEyes((prev) => !prev), 'assist.calc.eyes.yes', 'assist.calc.eyes.no')}
                </>
              ), blank(screenHoursStr, breakMinsStr), visionReady, visionReport.validationError, (
                <View style={[styles.adviceBox, { backgroundColor: tokens.canvas, borderColor: tokens.rule }]}>
                  <Icon name="check-circle" size={18} color={tokens.positive} />
                  <Text style={[styles.adviceText, { color: tokens.text }]}>
                    <Text style={styles.strong}>{t('assist.calc.eyes.ruleTitle')} </Text>
                    {t('assist.calc.eyes.rule')}
                  </Text>
                </View>
              ))}
              {answer(
                'assist.calc.eyes.label',
                visionReady,
                visionReport.riskBand ? t(EYE_LABEL[visionReport.riskBand]) : '',
                visionReport.riskBand ? t(visionReport.riskBand === 'low' ? 'assist.calc.eyes.breaksOk' : 'assist.calc.eyes.moreBreaks') : null,
                visionReport.riskBand ? t(EYE_CONTEXT[visionReport.riskBand]) : null,
              )}
            </View>
          )}

          {activeTab === 'HYDRATION' && (
            <View style={[styles.pair, beside && styles.pairWide]}>
              {inputsCard('assist.calc.fluid.title', 'assist.calc.fluid.subtitle', (
                <>
                  {field('assist.calc.weight', 'assist.calc.weightSpoken', hydroWeightStr, setHydroWeightStr, 'decimal-pad')}
                  {field('assist.calc.fluid.exercise', 'assist.calc.fluid.exercise', activityMinsStr, setActivityMinsStr, 'number-pad')}
                  {toggle('assist.calc.fluid.heat', 'assist.calc.fluid.heatSpoken', isHotClimate, () => setIsHotClimate((prev) => !prev), 'assist.calc.fluid.hot', 'assist.calc.fluid.mild')}
                </>
              ), blank(hydroWeightStr, activityMinsStr), hydrationReady, hydrationReport.validationError)}
              {answer(
                'assist.calc.fluid.label',
                hydrationReady,
                <>{hydrationReport.recommendedDailyLiters} <Text style={styles.unit}>{t('assist.calc.fluid.unit')}</Text></>,
                t('assist.calc.fluid.glasses', { count: hydrationReport.glassCount8Oz ?? 0 }),
                t('assist.calc.fluid.ctx'),
              )}
            </View>
          )}
        </View>}
      </View>

      {/* Footer Medical Disclaimer */}
      <View style={[styles.globalDisclaimer, { backgroundColor: tokens.canvas, borderColor: tokens.ruleSoft }]}>
        <Icon name="info" size={16} color={tokens.text3} />
        <Text style={[styles.globalDisclaimerText, { color: tokens.text3 }]}>{t('assist.calc.disclaimer')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginVertical: 12 },
  frame: { gap: 14 },
  frameWide: { flexDirection: 'row', alignItems: 'flex-start' },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  list: { gap: 10 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1 },
  rail: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 8, borderRadius: 24 },
  railWide: { flexDirection: 'column', flexWrap: 'nowrap', width: 250 },
  railBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 18, borderWidth: 1.5 },
  railBtnWide: { minHeight: 60, paddingHorizontal: 12 },
  orb: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  railText: { flexShrink: 1 },
  railLabel: { fontSize: 14, fontWeight: '800' },
  railSub: { fontSize: 12, marginTop: 1 },
  stage: { flex: 1, minWidth: 0 },
  pair: { gap: 14 },
  pairWide: { flexDirection: 'row', alignItems: 'stretch' },
  card: { flex: 1, minWidth: 0, padding: 20, borderRadius: 24, borderWidth: 1 },
  title: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  subtitle: { fontSize: 13, marginTop: 2, marginBottom: 16 },
  inputsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 12 },
  inputCol: { flex: 1, minWidth: 140 },
  inputLabel: { fontSize: 12.5, fontWeight: '700', marginBottom: 6 },
  textInput: { height: 48, borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 14, fontSize: 15, fontWeight: '700' },
  toggleBtn: { height: 48, borderWidth: 1.5, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  toggleBtnText: { fontSize: 13, fontWeight: '800' },
  answer: { overflow: 'hidden', padding: 22, borderRadius: 24, gap: 10 },
  answerWide: { width: 300 },
  answerBlob: { position: 'absolute', right: -50, top: -50, width: 190, height: 190, borderRadius: 95, opacity: 0.28 },
  answerEmpty: { gap: 10, paddingVertical: 12 },
  metricLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  bigVal: { fontSize: 44, lineHeight: 50, fontWeight: '800', letterSpacing: -1 },
  unit: { fontSize: 16, fontWeight: '700' },
  chip: { alignSelf: 'flex-start', minHeight: 30, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontSize: 12.5, fontWeight: '800' },
  contextNote: { fontSize: 13, lineHeight: 19, fontWeight: '500' },
  subPanel: { borderWidth: 1, borderRadius: 16, padding: 12, marginTop: 4 },
  miniTitle: { fontSize: 11, fontWeight: '700' },
  miniVal: { fontSize: 16, fontWeight: '800', marginVertical: 4 },
  microText: { fontSize: 11, lineHeight: 15 },
  sectionSubtitle: { fontSize: 13, fontWeight: '700', marginTop: 6, marginBottom: 8 },
  zonesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  zoneItem: { flex: 1, minWidth: 130, padding: 10, borderRadius: 12, borderWidth: 1 },
  zoneName: { fontSize: 11, fontWeight: '700' },
  zoneBpm: { fontSize: 14, fontWeight: '800', marginVertical: 2 },
  adviceBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, borderWidth: 1 },
  adviceText: { fontSize: 12.5, lineHeight: 18, flex: 1 },
  strong: { fontWeight: '800' },
  alertBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
  alertText: { fontSize: 12.5, flex: 1 },
  globalDisclaimer: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 16, borderWidth: 1, marginTop: 12 },
  globalDisclaimerText: { fontSize: 12, lineHeight: 17, flex: 1 },
});
