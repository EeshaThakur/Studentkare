import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { LandingWellnessSlides } from '@/features/landing/views/LandingWellnessSlides';
import { SignInFrame } from '@/features/auth/views/SignInFrame';
import '@/features/landing/views/landingHome.css';

const meta = { title: 'Design system/Narrow public screens' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const AuthHeaderAt320: Story = {
  render: () => (
    <div style={{ width: 320 }}>
      <SignInFrame web={false} regionLabel="auth.signIn" onBack={() => undefined}>{null}</SignInFrame>
    </div>
  ),
};

export const WellnessControlsAt320: Story = {
  render: () => (
    <div className="sk-psite-page" style={{ width: 320 }}>
      <LandingWellnessSlides />
    </div>
  ),
};
