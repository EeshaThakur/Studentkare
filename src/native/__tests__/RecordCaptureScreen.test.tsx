import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidateSessionScope, setSessionAccount } from '@/core/session/sessionScope';
import { translate } from '@/i18n';

const mocks = vi.hoisted(() => ({ take: vi.fn(), upload: vi.fn(), cleanup: vi.fn() }));
vi.mock('../recordUpload', () => ({ uploadRecordPhoto: mocks.upload }));
vi.mock('../captureCleanup', () => ({ removeCapturedPhoto: mocks.cleanup }));
vi.mock('expo-camera', async () => {
  const react = await import('react');
  return {
    CameraView: react.forwardRef((_props, ref) => {
      react.useImperativeHandle(ref, () => ({ takePictureAsync: mocks.take }));
      return null;
    }),
    useCameraPermissions: () => [{ granted: true, canAskAgain: true }, vi.fn()],
  };
});
import { RecordCaptureScreen } from '../RecordCaptureScreen';

const photo = { uri: 'file:///cache/Camera/synthetic.jpg', width: 1200, height: 1600 };
beforeEach(() => {
  invalidateSessionScope(); setSessionAccount('synthetic-A');
  mocks.take.mockReset().mockResolvedValue(photo);
  mocks.upload.mockReset().mockResolvedValue(undefined);
  mocks.cleanup.mockReset().mockResolvedValue(undefined);
});
afterEach(() => invalidateSessionScope());

async function preview() {
  fireEvent.click(screen.getByRole('button', { name: translate('en', 'capture.shutterSpoken') }));
  await screen.findByRole('img', { name: translate('en', 'capture.previewLabel') });
}

describe('native capture screen lifecycle wiring', () => {
  it('disposes the current preview on unmount', async () => {
    const view = render(<RecordCaptureScreen onDone={vi.fn()} />);
    await preview(); view.unmount();
    await waitFor(() => expect(mocks.cleanup).toHaveBeenCalledExactlyOnceWith(photo));
  });

  it('disposes the current preview on account invalidation', async () => {
    render(<RecordCaptureScreen onDone={vi.fn()} />);
    await preview();
    invalidateSessionScope();
    await waitFor(() => expect(mocks.cleanup).toHaveBeenCalledExactlyOnceWith(photo));
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('disables retake and clinical metadata controls until save completes', async () => {
    let finish: () => void = () => undefined;
    mocks.upload.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    render(<RecordCaptureScreen onDone={vi.fn()} />);
    await preview();
    fireEvent.change(screen.getByLabelText(translate('en', 'capture.titleLabel')), { target: { value: 'Synthetic record' } });
    fireEvent.click(screen.getByRole('radio', { name: translate('en', 'capture.cat.LAB') }));
    fireEvent.click(screen.getByRole('button', { name: translate('en', 'capture.save') }));
    expect(screen.getByRole('button', { name: translate('en', 'capture.retake') })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText(translate('en', 'capture.titleLabel'))).toHaveAttribute('readonly');
    for (const radio of screen.getAllByRole('radio')) expect(radio).toHaveAttribute('aria-disabled', 'true');
    expect(mocks.cleanup).not.toHaveBeenCalled();
    finish();
    await screen.findByText(translate('en', 'capture.saved'));
    expect(mocks.cleanup).toHaveBeenCalledExactlyOnceWith(photo);
  });

  it('offers a cleanup retry after a saved file cannot be removed', async () => {
    mocks.cleanup.mockRejectedValueOnce(new Error('Synthetic failure')).mockResolvedValue(undefined);
    render(<RecordCaptureScreen onDone={vi.fn()} />);
    await preview();
    fireEvent.change(screen.getByLabelText(translate('en', 'capture.titleLabel')), { target: { value: 'Synthetic record' } });
    fireEvent.click(screen.getByRole('radio', { name: translate('en', 'capture.cat.LAB') }));
    fireEvent.click(screen.getByRole('button', { name: translate('en', 'capture.save') }));
    await screen.findByText(translate('en', 'capture.cleanupFailed'));
    fireEvent.click(screen.getByRole('button', { name: translate('en', 'capture.cleanupRetry') }));
    await waitFor(() => expect(screen.queryByText(translate('en', 'capture.cleanupFailed'))).toBeNull());
    expect(screen.getByText(translate('en', 'capture.saved'))).toBeInTheDocument();
  });
});
