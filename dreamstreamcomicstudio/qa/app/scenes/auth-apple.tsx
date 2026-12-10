// QA scene `auth-apple` (the scene contract is in qa/app/index.tsx): the sign-in card once the owner has configured
// Sign in with Apple (docs/features/sign-in-with-apple.md), with Google on too: Continue with Apple above Continue
// with Google, "Or continue with email", then the password step and its "Enter Studio" submit. Both availability
// checks are fixtures, so nothing reaches the network, and nothing is submitted. In light Apple's button is "white with
// outline" and "Enter Studio" is the one primary; in dark it is Apple's white, which beside "Enter Studio" on a desk
// view is the named exception in docs/design/clean-and-smooth.md §6. (The card without providers is `auth-signin`.)

import React from 'react';
import { AuthPage } from '../../../components/AuthPage';
import type { QaAppScene } from '../index';

const noop = () => undefined;
const availableInFixture = async () => true;

const AuthAppleScene: React.FC = () => (
  <AuthPage onLoginSuccess={noop} onOpenPrivacy={noop} onOpenTerms={noop} checkGoogleAvailability={availableInFixture} checkAppleAvailability={availableInFixture} />
);

const scene: QaAppScene = { id: 'auth-apple', title: 'Sign in with Apple and Google offered', Scene: AuthAppleScene };
export default scene;
