import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import { toast } from '@/components/ui/use-toast';
import { messages } from '@/i18n';
import Login from './Login';
import Register from './Register';
import ForgotPassword from './ForgotPassword';
import ResetPassword from './ResetPassword';

// The four sign-in pages in both languages. The words the pages own follow the
// language; a message the sign-in service returns is shown as written, and the
// example address in a field is the same in either language.

vi.mock('@/api/federationClient', () => ({
  federation: {
    auth: {
      loginViaEmailPassword: vi.fn(),
      loginWithProvider: vi.fn(),
      register: vi.fn(),
      verifyOtp: vi.fn(),
      resendOtp: vi.fn(),
      setToken: vi.fn(),
      resetPasswordRequest: vi.fn(),
      resetPassword: vi.fn(),
    },
  },
}));
vi.mock('@/components/ui/use-toast', () => ({ toast: vi.fn() }));

const es = messages['es-PR'];
const en = messages.en;

function show(page, { locale = 'es-PR', path = '/' } = {}) {
  return render(
    <HubLocale locale={locale}>
      <MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>
    </HubLocale>,
  );
}

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  // The verification-code field measures itself.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  document.elementFromPoint ??= () => null;
});
afterEach(cleanup);

describe('Login', () => {
  it('reads in Spanish and passes the accessibility check', async () => {
    const { container } = show(<Login />);
    expect(screen.getByRole('heading', { level: 1, name: es['auth.login.title'] })).toBeTruthy();
    expect(screen.getByText(es['auth.login.subtitle'])).toBeTruthy();
    expect(screen.getByRole('button', { name: es['auth.google'] })).toBeTruthy();
    expect(screen.getByLabelText(es['auth.email'])).toBeTruthy();
    expect(screen.getByLabelText(es['auth.password'])).toBeTruthy();
    expect(screen.getByRole('link', { name: es['auth.login.forgot'] })).toBeTruthy();
    expect(screen.getByRole('link', { name: es['auth.login.create'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: es['auth.login.submit'] })).toBeTruthy();
    expect(screen.getByPlaceholderText('you@example.com')).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('reads in English', () => {
    show(<Login />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Log in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
  });

  it("shows the service's message as written, and its own sentence when there is none", async () => {
    federation.auth.loginViaEmailPassword.mockRejectedValueOnce(new Error('Account locked by operator'));
    show(<Login />);
    type(es['auth.email'], 'a@example.org');
    type(es['auth.password'], 'secret');
    fireEvent.click(screen.getByRole('button', { name: es['auth.login.submit'] }));
    expect((await screen.findByRole('alert')).textContent).toBe('Account locked by operator');

    federation.auth.loginViaEmailPassword.mockRejectedValueOnce({});
    fireEvent.click(screen.getByRole('button', { name: es['auth.login.submit'] }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(es['auth.login.failed']));
  });
});

describe('Register', () => {
  it('reads in Spanish and passes the accessibility check', async () => {
    const { container } = show(<Register />);
    expect(screen.getByRole('heading', { level: 1, name: es['auth.register.title'] })).toBeTruthy();
    expect(screen.getByLabelText(es['auth.confirm_password'])).toBeTruthy();
    expect(screen.getByRole('link', { name: es['auth.login.submit'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: es['auth.register.submit'] })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('reads in English', () => {
    show(<Register />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1, name: 'Create your account' })).toBeTruthy();
    expect(screen.getByLabelText('Confirm Password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
  });

  it('names its own check in Spanish without calling the service', () => {
    show(<Register />);
    type(es['auth.email'], 'a@example.org');
    type(es['auth.password'], 'one');
    type(es['auth.confirm_password'], 'two');
    fireEvent.click(screen.getByRole('button', { name: es['auth.register.submit'] }));
    expect(screen.getByRole('alert').textContent).toBe(es['auth.passwords_mismatch']);
    expect(federation.auth.register).not.toHaveBeenCalled();
  });

  it('shows the verification step in Spanish, with the address as typed', async () => {
    federation.auth.register.mockResolvedValueOnce({});
    federation.auth.resendOtp.mockResolvedValueOnce({});
    const { container } = show(<Register />);
    type(es['auth.email'], 'a@example.org');
    type(es['auth.password'], 'same');
    type(es['auth.confirm_password'], 'same');
    fireEvent.click(screen.getByRole('button', { name: es['auth.register.submit'] }));

    expect(await screen.findByRole('heading', { level: 1, name: es['auth.verify.title'] })).toBeTruthy();
    expect(screen.getByText(es['auth.verify.subtitle'].replace('{email}', 'a@example.org'))).toBeTruthy();
    expect(screen.getByLabelText(es['auth.verify.code'])).toBeTruthy();
    expect(screen.getByRole('button', { name: es['auth.verify.submit'] }).disabled).toBe(true);
    expect((await axe(container)).violations).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: es['auth.verify.resend'] }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({
      title: es['auth.verify.sent_title'],
      description: es['auth.verify.sent_body'],
    }));
  });
});

describe('ForgotPassword', () => {
  it('reads in Spanish, before and after sending, and passes the accessibility check', async () => {
    federation.auth.resetPasswordRequest.mockResolvedValueOnce({});
    const { container } = show(<ForgotPassword />);
    expect(screen.getByRole('heading', { level: 1, name: es['auth.forgot.title'] })).toBeTruthy();
    expect(screen.getByRole('link', { name: es['auth.forgot.back'] })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);

    type(es['auth.forgot.email'], 'a@example.org');
    fireEvent.click(screen.getByRole('button', { name: es['auth.forgot.submit'] }));
    expect((await screen.findByRole('status')).textContent).toBe(es['auth.forgot.sent']);
  });

  it('reads in English', () => {
    show(<ForgotPassword />, { locale: 'en' });
    expect(screen.getByRole('heading', { level: 1, name: 'Reset password' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send reset link' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to log in' })).toBeTruthy();
  });
});

describe('ResetPassword', () => {
  it('explains a link with no token in Spanish', async () => {
    const { container } = show(<ResetPassword />, { path: '/reset-password' });
    expect(screen.getByRole('heading', { level: 1, name: es['auth.reset.invalid_title'] })).toBeTruthy();
    expect(screen.getByText(es['auth.reset.invalid_body'])).toBeTruthy();
    expect(screen.getByRole('link', { name: es['auth.reset.request_new'] })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('shows the form in Spanish and its failure sentence when the service gives none', async () => {
    federation.auth.resetPassword.mockRejectedValueOnce({});
    const { container } = show(<ResetPassword />, { path: '/reset-password?token=abc' });
    expect(screen.getByRole('heading', { level: 1, name: es['auth.reset.title'] })).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);

    type(es['auth.reset.new_password'], 'same');
    type(es['auth.confirm_password'], 'same');
    fireEvent.click(screen.getByRole('button', { name: es['auth.reset.submit'] }));
    expect((await screen.findByRole('alert')).textContent).toBe(es['auth.reset.failed']);
    expect(federation.auth.resetPassword).toHaveBeenCalledWith({ resetToken: 'abc', newPassword: 'same' });
  });

  it('reads in English', () => {
    show(<ResetPassword />, { locale: 'en', path: '/reset-password?token=abc' });
    expect(screen.getByRole('heading', { level: 1, name: en['auth.reset.title'] })).toBeTruthy();
    expect(screen.getByLabelText('New Password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeTruthy();
  });
});

describe('the language switch before signing in', () => {
  it('is on every sign-in page and changes the page and lang', () => {
    show(<Login />, { locale: 'en' });
    expect(screen.getByRole('button', { name: 'English' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Español' }));
    expect(document.documentElement.lang).toBe('es-PR');
    expect(screen.getByRole('heading', { level: 1, name: es['auth.login.title'] })).toBeTruthy();
    cleanup();
    for (const page of [<Register key="r" />, <ForgotPassword key="f" />, <ResetPassword key="p" />]) {
      show(page, { locale: 'en', path: '/x?token=abc' });
      expect(screen.getByRole('button', { name: 'Español' })).toBeTruthy();
      cleanup();
    }
  });
});
