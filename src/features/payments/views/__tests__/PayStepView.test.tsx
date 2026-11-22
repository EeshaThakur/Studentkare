import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/data/services/http';
import { PaymentRepository } from '../../data/PaymentRepository';
import { PayStepViewModel } from '../../viewmodel/PayStepViewModel';
import { PayStepView } from '../PayStepView';
import { LanguageProvider, translate, type Lang } from '@/i18n';

type Requester = typeof import('@/data/services/http').apiRequest;

const ORDER = 'ord_12345678abcd';
const base = `/orders/${ORDER}/payment`;
const MOCK_START = {
  configured: true, status: 'CREATED', intentId: 'pi_1', provider: 'mock', testMode: true,
  providerOrderId: 'mock_order_1', amountPaise: 45000, currency: 'INR', expiresAt: 0,
  payable: { kind: 'shop_order', id: ORDER }, checkout: { testCards: [] },
};
const RZP_START = { ...MOCK_START, provider: 'razorpay', testMode: false, providerOrderId: 'order_RZP1', checkout: { keyId: 'rzp_test_key' } };
const PAID = { outcome: 'PAID', paymentStatus: 'PAID', provider: 'mock', testMode: true, amountPaise: 45000, paymentDueAt: null, payments: [] };

function renderWith(routes: Record<string, unknown>, lang: Lang = 'en') {
  const request = vi.fn(async (path: string, init?: RequestInit) => {
    const answer = routes[`${init?.method ?? 'GET'} ${path}`];
    if (answer instanceof Error) throw answer;
    return answer;
  }) as unknown as Requester;
  const vm = new PayStepViewModel(ORDER, 45000, new PaymentRepository(request));
  const handlers = { onBack: vi.fn(), onTrack: vi.fn(), onOrders: vi.fn() };
  render(<LanguageProvider initial={lang}><PayStepView viewModel={vm} {...handlers} /></LanguageProvider>);
  return { vm, ...handlers };
}

describe('PayStepView', () => {
  it.each<Lang>(['en', 'te', 'hi'])('keeps unknown payment results pending through failed rechecks in %s', async lang => {
    const { vm } = renderWith({
      [`POST ${base}`]: MOCK_START,
      [`POST ${base}/mock-checkout`]: { providerOrderId: 'mock_order_1', providerPaymentId: 'attempt', signature: 'sig', outcome: 'captured', errorCode: '', testMode: true },
      [`POST ${base}/verify`]: new ApiError('Synthetic lost acknowledgement', 0),
      [`GET ${base}`]: new ApiError('Synthetic unavailable status', 0),
    }, lang);
    fireEvent.click(await screen.findByRole('button', { name: translate(lang, 'pay.ctaTest', { amount: '₹450' }) }));
    await screen.findByTestId('pay-pending');
    for (let check = 0; check < 2; check += 1) {
      fireEvent.click(screen.getByRole('button', { name: translate(lang, 'pay.pending.check') }));
      expect(await screen.findByText(translate(lang, 'pay.error.status'))).toBeInTheDocument();
      await vi.waitFor(() => expect(vm.checkingStatus).toBe(false));
      expect(vm.phase).toBe('pending');
      expect(screen.queryByTestId('pay-cta')).toBeNull();
      expect(screen.queryByTestId('pay-retry')).toBeNull();
      expect(screen.queryByText(translate(lang, 'pay.error.start'))).toBeNull();
    }
  });

  it('selects payment methods with Space and arrows, skips unavailable choices, and does not start checkout', async () => {
    const { vm } = renderWith({ [`POST ${base}`]: RZP_START });
    const card = await screen.findByTestId('pay-method-card');
    card.focus(); await userEvent.keyboard(' ');
    expect(vm.method).toBe('card');
    expect(card).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByTestId('pay-method-netbanking')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByTestId('pay-method-upi')).toHaveFocus();
    expect(vm.phase).toBe('ready');
  });

  it('selects synthetic test outcomes through the same keyboard group', async () => {
    const { vm } = renderWith({ [`POST ${base}`]: MOCK_START });
    const failed = await screen.findByTestId('pay-test-declined');
    failed.focus(); await userEvent.keyboard(' ');
    expect(vm.testCard).toBe('declined');
    expect(failed).toHaveAttribute('aria-checked', 'true');
    expect(vm.phase).toBe('ready');
  });
  it('labels the mock gateway as a test payment everywhere it shows', async () => {
    renderWith({ [`POST ${base}`]: MOCK_START });
    expect(await screen.findByTestId('pay-test-note')).toHaveTextContent('This is a test payment');
    expect(screen.getByTestId('pay-test-badge')).toHaveTextContent('Test payment');
    expect(screen.getByRole('radio', { name: /Payment goes through/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Bank declines the payment/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay ₹450 · test' })).toBeInTheDocument();
    expect(screen.getByTestId('pay-total')).toHaveTextContent('₹450');
  });

  it('shows the gateway methods, with Kare points and cash on delivery not offered', async () => {
    renderWith({ [`POST ${base}`]: RZP_START });
    expect(await screen.findByText('Pay with'.toUpperCase())).toBeInTheDocument();
    expect(screen.queryByTestId('pay-test-badge')).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /UPI/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: /Debit or credit card/ }));
    expect(screen.getByRole('radio', { name: /Debit or credit card/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /Kare points/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('radio', { name: /Cash on delivery/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Pay ₹450' })).toBeInTheDocument();
    expect(screen.getByText(/never stores your card details/)).toBeInTheDocument();
  });

  it('pays with a test card and offers tracking', async () => {
    const { onTrack } = renderWith({
      [`POST ${base}`]: MOCK_START,
      [`POST ${base}/mock-checkout`]: { providerOrderId: 'mock_order_1', providerPaymentId: 'mock_pay_1', signature: 'sig', outcome: 'captured', errorCode: '', testMode: true },
      [`POST ${base}/verify`]: PAID,
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹450 · test' }));
    expect(await screen.findByTestId('pay-paid')).toHaveTextContent('Test payment of ₹450 done');
    expect(screen.getByTestId('pay-paid')).toHaveTextContent('No real money moved.');
    expect(screen.getByTestId('pay-paid')).toHaveTextContent('Order reference ORD_1234');
    expect(screen.getByRole('button', { name: 'Receipt, not available yet' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Track order' }));
    expect(onTrack).toHaveBeenCalled();
  });

  it('shows the refund guidance for a duplicate late capture without success or tracking', async () => {
    renderWith({
      [`POST ${base}`]: MOCK_START,
      [`POST ${base}/mock-checkout`]: { providerOrderId: 'mock_order_1', providerPaymentId: 'p', signature: 'sig', outcome: 'captured', errorCode: '', testMode: true },
      [`POST ${base}/verify`]: { ...PAID, outcome: 'DUPLICATE', paymentStatus: 'EXPIRED' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹450 · test' }));
    expect(await screen.findByTestId('pay-late')).toBeInTheDocument();
    expect(screen.queryByTestId('pay-paid')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Track order' })).toBeNull();
  });

  it('explains a decline and lets the student try again', async () => {
    renderWith({
      [`POST ${base}`]: MOCK_START,
      [`POST ${base}/mock-checkout`]: { providerOrderId: 'mock_order_1', providerPaymentId: 'mock_pay_2', signature: 's', outcome: 'failed', errorCode: 'card_declined', testMode: true },
      [`POST ${base}/verify`]: { ...PAID, outcome: 'FAILED', paymentStatus: 'UNPAID' },
    });
    fireEvent.click(await screen.findByRole('radio', { name: /Bank declines the payment/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₹450 · test' }));
    const failed = await screen.findByTestId('pay-failed');
    expect(failed).toHaveTextContent('Your bank declined it. Nothing was charged.');
    expect(screen.getByRole('alert')).toHaveTextContent('Payment failed');
    fireEvent.click(screen.getByRole('button', { name: 'Try another method' }));
    expect(await screen.findByRole('button', { name: 'Pay ₹450 · test' })).toBeInTheDocument();
  });

  it('retries the same amount from a decline, on the same provider order', async () => {
    const request = renderWith({
      [`POST ${base}`]: MOCK_START,
      [`POST ${base}/mock-checkout`]: { providerOrderId: 'mock_order_1', providerPaymentId: 'mock_pay_2', signature: 's', outcome: 'failed', errorCode: 'card_declined', testMode: true },
      [`POST ${base}/verify`]: { ...PAID, outcome: 'FAILED', paymentStatus: 'UNPAID' },
    });
    fireEvent.click(await screen.findByRole('radio', { name: /Bank declines the payment/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pay ₹450 · test' }));
    await screen.findByTestId('pay-failed');
    expect(screen.queryByTestId('result-confetti')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry ₹450' }));
    expect(await screen.findByTestId('pay-failed')).toBeInTheDocument();
    expect(request.onTrack).not.toHaveBeenCalled();
  });

  it('says when online payment is not connected', async () => {
    const { onOrders } = renderWith({ [`POST ${base}`]: { configured: false, status: 'UNAVAILABLE', provider: '', message: '' } });
    expect(await screen.findByTestId('pay-unavailable')).toHaveTextContent('Your order ORD_1234 is saved as a request. Nothing was charged.');
    fireEvent.click(screen.getByRole('button', { name: 'Go to my orders' }));
    expect(onOrders).toHaveBeenCalled();
  });

  it('shows a calm error with a reference and a retry', async () => {
    renderWith({ [`POST ${base}`]: new ApiError('Bad gateway', 502) });
    expect(await screen.findByText('Payment didn\'t go through')).toBeInTheDocument();
    expect(screen.getByText(/This is on our side, not yours/)).toBeInTheDocument();
    expect(screen.getByText(/ORD_1234/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('goes back to delivery from the header', async () => {
    const { onBack } = renderWith({ [`POST ${base}`]: MOCK_START });
    fireEvent.click(await screen.findByRole('button', { name: 'Back to delivery' }));
    expect(onBack).toHaveBeenCalled();
  });
});
