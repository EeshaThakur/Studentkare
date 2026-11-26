import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { observer } from 'mobx-react-lite';
import { useT } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { Button, Chip, Sheet, TextField } from '@/design-system';
import { Icon } from '@/design-system/icons';
import type { SkIconName } from '@/design-system/icons';
import { M2Note, M2Pill, m2Text } from '@/design-system/m2';
import type { M2PillTone } from '@/design-system/m2/M2Surfaces';
import { color, font, fontWeight, radius, space } from '@/design-system/theme';
import { IMPORT_FOLDERS, IMPORT_MAX_FILES, VaultImportViewModel } from '../viewmodel/VaultImportViewModel';
import type { ImportFolder, ImportItem, ImportRefusal, ImportState, PickedVaultFile } from '../viewmodel/VaultImportViewModel';

/**
 * Add several records at once (RecordsVault upload sheet; plan
 * tier1-record-import-2026-11-16 parts A and B, board artboard "Record import").
 * The student picks a folder or "Choose for me", chooses up to twenty files, can
 * rename each, and sees every file's own result. A folder the student picks is
 * never changed by the system; "Choose for me" files are labelled "Filed for you".
 */
const FOLDER_LABEL: Record<ImportFolder, MessageKey> = {
  AUTO: 'swt.vault.import.auto',
  PRESCRIPTION: 'swt.vault.type.PRESCRIPTION',
  LAB: 'swt.vault.type.LAB',
  VACCINE: 'swt.vault.type.VACCINE',
  DISCHARGE_SUMMARY: 'swt.vault.type.DISCHARGE_SUMMARY',
  CAMP_REPORT: 'swt.vault.type.CAMP_REPORT',
  OTHER: 'swt.vault.type.OTHER',
};
const REFUSAL: Record<ImportRefusal, MessageKey> = {
  tooLarge: 'swt.vault.import.refused.tooLarge',
  type: 'swt.vault.import.refused.type',
  title: 'swt.vault.import.refused.title',
  virus: 'swt.vault.import.refused.virus',
  failed: 'swt.vault.import.refused.failed',
};
const STATE: Record<ImportState, { label: MessageKey; tone: M2PillTone; icon: SkIconName }> = {
  waiting: { label: 'swt.vault.import.state.waiting', tone: 'neutral', icon: 'clock' },
  sending: { label: 'swt.vault.import.state.sending', tone: 'action', icon: 'upload' },
  added: { label: 'swt.vault.import.state.added', tone: 'positive', icon: 'check-circle' },
  duplicate: { label: 'swt.vault.import.state.duplicate', tone: 'neutral', icon: 'copy' },
  refused: { label: 'swt.vault.import.state.refused', tone: 'attention', icon: 'alert-triangle' },
  unconfirmed: { label: 'swt.vault.import.state.unconfirmed', tone: 'attention', icon: 'alert-triangle' },
};
const isFolder = (value: string): value is ImportFolder => (IMPORT_FOLDERS as readonly string[]).includes(value);

export interface VaultImportSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Reloads the vault after confirmed records or an uncertain upload outcome. */
  onRefresh?: () => void;
  /** "Adding a lab report to type its values?": the existing report upload. Omitted: no link. */
  onLabReport?: () => void;
  /** Chooses the files (the browser's picker). Tests pass their own. */
  pick: () => Promise<PickedVaultFile[]>;
  /** Tests pass a view-model with a stubbed request. */
  viewModel?: VaultImportViewModel;
}

export const VaultImportSheet = observer(function VaultImportSheet({ visible, onClose, onRefresh, onLabReport, pick, viewModel }: VaultImportSheetProps) {
  const t = useT();
  const [vm] = useState(() => viewModel ?? new VaultImportViewModel());
  useEffect(() => () => vm.dispose(), [vm]);
  const count = vm.count;
  const waiting = count.waiting;
  const choose = async () => vm.addFiles(await pick());
  const start = async () => {
    if (await vm.start()) onRefresh?.();
  };
  const close = () => { vm.reset(); onClose(); };

  const resultLine = (item: ImportItem): string | null => {
    if (item.state === 'refused' && item.refusal) return t(REFUSAL[item.refusal]);
    if (item.state === 'unconfirmed') return t('swt.vault.import.unconfirmedHelp');
    if ((item.state === 'added' || item.state === 'duplicate') && isFolder(item.category)) {
      return t(item.filedForYou ? 'swt.vault.import.filedForYou' : 'swt.vault.import.addedTo', { folder: t(FOLDER_LABEL[item.category]) });
    }
    return null;
  };

  return (
    <Sheet visible={visible} title={t('swt.vault.import.title')} subtitle={t('swt.vault.import.sub', { max: IMPORT_MAX_FILES })} onClose={close} busy={vm.running} testID="vault-import">
      <View style={styles.stack}>
        <Text style={m2Text.eyebrow}>{t('swt.vault.import.folderLabel')}</Text>
        <View style={styles.chips} role="group" aria-label={t('swt.vault.import.folderLabel')}>
          {IMPORT_FOLDERS.map((folder) => (
            <Chip key={folder} label={t(FOLDER_LABEL[folder])} selected={vm.folder === folder} disabled={vm.running}
              onPress={() => vm.setFolder(folder)} testID={`vault-import-folder-${folder}`} />
          ))}
        </View>
        <Text style={styles.help}>{t(vm.folder === 'AUTO' ? 'swt.vault.import.autoHelp' : 'swt.vault.import.pickHelp')}</Text>

        {vm.finished ? null : (
          <Button label={t(vm.items.length ? 'swt.vault.import.chooseMore' : 'swt.vault.import.choose')} variant="secondary" fullWidth
            disabled={vm.running || vm.items.length >= IMPORT_MAX_FILES}
            icon={<Icon name="upload" size={16} color={color.action} strokeWidth={2.4} />} onPress={() => void choose()} testID="vault-import-choose" />
        )}
        {vm.overLimit > 0 ? <M2Note tone="attention" icon="alert-triangle" announce>{t('swt.vault.import.overLimit', { count: vm.overLimit, max: IMPORT_MAX_FILES })}</M2Note> : null}

        {vm.items.length ? (
          <View style={styles.list} testID="vault-import-list">
            {vm.items.map((item) => {
              const state = STATE[item.state];
              const line = resultLine(item);
              const attention = item.state === 'refused' || item.state === 'unconfirmed';
              return (
                <View key={item.key} style={styles.row} testID={`vault-import-row-${item.key}`}>
                  <View style={styles.rowHead}>
                    <Icon name="file-text" size={18} color={color.text2} strokeWidth={2.2} />
                    <Text style={styles.fileName} numberOfLines={1}>{item.file.name}</Text>
                    <M2Pill label={t(state.label)} tone={state.tone} icon={state.icon} testID={`vault-import-state-${item.key}`} />
                    {item.state === 'waiting' || item.state === 'refused' ? (
                      <Pressable role="button" accessibilityRole="button" accessibilityLabel={t('swt.vault.import.remove', { name: item.file.name })}
                        aria-label={t('swt.vault.import.remove', { name: item.file.name })} disabled={vm.running}
                        onPress={() => vm.remove(item.key)} style={styles.remove} testID={`vault-import-remove-${item.key}`}>
                        <Icon name="x" size={16} color={color.text2} strokeWidth={2.4} />
                      </Pressable>
                    ) : null}
                  </View>
                  {item.state === 'waiting' ? (
                    <TextField label={t('swt.vault.import.titleLabel')} value={item.title} onChangeText={(next) => vm.setTitle(item.key, next)}
                      maxLength={160} disabled={vm.running} error={item.title.trim() ? undefined : t('swt.vault.import.refused.title')} testID={`vault-import-title-${item.key}`} />
                  ) : null}
                  {line ? <Text style={[styles.result, attention && styles.resultRefused]} role={attention ? 'alert' : undefined}>{line}</Text> : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {vm.finished ? (
          <View style={styles.stack}>
            <Text style={styles.summary} role="status" testID="vault-import-summary">
              {t(count.unconfirmed ? 'swt.vault.import.summaryUnconfirmed' : 'swt.vault.import.summary', {
                added: count.added, duplicate: count.duplicate, refused: count.refused, unconfirmed: count.unconfirmed,
              })}
            </Text>
            <Button label={t('swt.vault.import.done')} fullWidth onPress={close} testID="vault-import-done" />
            <Button label={t('swt.vault.import.another')} variant="secondary" fullWidth onPress={() => vm.reset()} testID="vault-import-another" />
          </View>
        ) : vm.items.length ? (
          <Button label={t('swt.vault.import.start', { count: waiting })} fullWidth busy={vm.running} disabled={!vm.canStart}
            onPress={() => void start()} testID="vault-import-start" />
        ) : null}

        {onLabReport && !vm.running ? (
          <Button label={t('swt.vault.import.labReport')} variant="ghost" fullWidth onPress={() => { close(); onLabReport(); }} testID="vault-import-lab" />
        ) : null}
      </View>
    </Sheet>
  );
});

const styles = StyleSheet.create({
  stack: { gap: space.s12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s8 },
  help: { fontFamily: font.family.sans, fontSize: 13, lineHeight: 19, color: color.text2 },
  list: { gap: space.s10 },
  row: { gap: space.s8, padding: space.s12, borderRadius: radius.xl, borderWidth: 1, borderColor: color.rule, backgroundColor: color.surface },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.s8 },
  fileName: { flex: 1, minWidth: 0, fontFamily: font.family.sans, fontSize: 14, fontWeight: fontWeight(font.weight.strong), color: color.text },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full },
  result: { fontFamily: font.family.sans, fontSize: 13, lineHeight: 19, color: color.text2 },
  resultRefused: { color: color.attention },
  summary: { fontFamily: font.family.sans, fontSize: 15, lineHeight: 22, fontWeight: fontWeight(font.weight.strong), color: color.text },
});
