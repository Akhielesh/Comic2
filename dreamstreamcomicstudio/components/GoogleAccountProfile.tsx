import { SignupUsername } from './SignupUsername';
import { SignupLegalPreview } from './SignupLegalPreview';
import { WRAP_TEXT } from './chat/studioDesign';
import React, { useState } from 'react';
import { Button } from './ds/Button';
import { Checkbox } from './ds/Checkbox';
import { Field } from './ds/Field';
import { Input } from './ds/Input';
import type { GoogleProfile } from '../services/googleSignIn';

interface ProfileProps {
  email: string; firstName: string; maxDob: string; busy: boolean; takenUsername?: string; onEditUsername?: () => void;
  onCancel: () => void;
}

/**
 * The profile a new account gives after a sign-in provider verified its address: the same fields and rules as
 * email sign-up (first name, username, date of birth, terms). Google's and Apple's sign-ups share it; Apple adds the
 * last name it sent the first time (optional) and says so when the address is a Hide My Email relay.
 */
export function ProviderAccountProfile({ provider, email, firstName, lastName, privateEmail, maxDob, busy, takenUsername, onEditUsername, onSubmit, onCancel }: ProfileProps & {
  provider: 'Google' | 'Apple'; lastName?: string; privateEmail?: boolean;
  onSubmit: (profile: GoogleProfile & { lastName?: string }) => void;
}) {
  const [name, setName] = useState(firstName);
  const [surname, setSurname] = useState(lastName ?? '');
  const [username, setUsername] = useState('');
  const [dob, setDob] = useState('');
  const [terms, setTerms] = useState(false);
  const withLastName = lastName !== undefined;
  return <form className="space-y-4" onSubmit={event => {
    event.preventDefault();
    if (!busy && terms) onSubmit({ firstName: name.trim(), username: username.trim(), dob, acceptedTerms: terms, ...(withLastName ? { lastName: surname.trim() } : {}) });
  }}>
    <p className={`${WRAP_TEXT} text-[var(--ds-muted)]`}>
      {privateEmail
        ? <>Apple is hiding your email. We will write to you through Apple's private address, {email}. Complete your profile to open the studio.</>
        : <>{provider} verified {email}. Complete your profile to open the studio.</>}
    </p>
    <Field label="First name" required><Input required autoComplete="given-name" maxLength={100} value={name} onChange={e => setName(e.target.value)} /></Field>
    {withLastName && <Field label="Last name (optional)"><Input autoComplete="family-name" maxLength={100} value={surname} onChange={e => setSurname(e.target.value)} /></Field>}
    <SignupUsername value={username} onChange={value => { setUsername(value); onEditUsername?.(); }} taken={takenUsername} onSignIn={onCancel} />
    <Field label="Date of birth" description="You must be at least 8 years old." required><Input required type="date" autoComplete="bday" max={maxDob} value={dob} onChange={e => setDob(e.target.value)} /></Field>
    <Checkbox checked={terms} onCheckedChange={setTerms} label={<SignupLegalPreview />} />
    <Button type="submit" disabled={!terms} loading={busy} className="w-full">Create account</Button>
    <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={onCancel}>Use another sign-in method</Button>
  </form>;
}

export function GoogleAccountProfile(props: ProfileProps & { onSubmit: (profile: GoogleProfile) => void }) {
  return <ProviderAccountProfile provider="Google" {...props} />;
}
