// Continue with Apple's part of the sign-in card: the button and the flow (docs/features/sign-in-with-apple.md). The
// card loads this module only when the backend says Apple is configured or an Apple sign-in may be coming back to the
// tab (services/appleSignInStatus.ts), so the site's first load carries none of it while Apple stays unconfigured.
export { AppleSignInButton } from './AppleSignInButton';
export { cancelAppleSignIn, completeAppleSignIn, pendingAppleSignIn, startAppleSignIn } from '../services/appleSignIn';
