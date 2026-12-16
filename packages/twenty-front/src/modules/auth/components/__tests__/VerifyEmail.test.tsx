import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { render, waitFor } from '@testing-library/react';
import { Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { SOURCE_LOCALE } from 'twenty-shared/translations';
import { AppPath } from 'twenty-shared/types';
import { ThemeProvider } from 'twenty-ui/theme';

import { VerifyEmail } from '@/auth/components/VerifyEmail';
import { clientConfigApiStatusState } from '@/client-config/states/clientConfigApiStatusState';
import {
  jotaiStore,
  resetJotaiStore,
} from '@/ui/utilities/state/jotai/jotaiStore';
import { dynamicActivate } from '~/utils/i18n/dynamicActivate';

const navigateMock = jest.fn();
const rebuiltRouterNavigateMock = jest.fn();
let mockCurrentNavigate = navigateMock;
const verifyEmailAndGetWorkspaceAgnosticTokenMock = jest.fn();
const verifyEmailAndGetLoginTokenMock = jest.fn();
const verifyLoginTokenMock = jest.fn();
const redirectToWorkspaceDomainMock = jest.fn();

let isOnAWorkspaceValue = false;

jest.mock('@/auth/hooks/useAuth', () => ({
  useAuth: () => ({
    verifyEmailAndGetWorkspaceAgnosticToken:
      verifyEmailAndGetWorkspaceAgnosticTokenMock,
    verifyEmailAndGetLoginToken: verifyEmailAndGetLoginTokenMock,
  }),
}));

jest.mock('@/auth/hooks/useVerifyLogin', () => ({
  useVerifyLogin: () => ({ verifyLoginToken: verifyLoginTokenMock }),
}));

jest.mock('@/domain-manager/hooks/useIsCurrentLocationOnAWorkspace', () => ({
  useIsCurrentLocationOnAWorkspace: () => ({
    isOnAWorkspace: isOnAWorkspaceValue,
  }),
}));

jest.mock('@/domain-manager/hooks/useRedirectToWorkspaceDomain', () => ({
  useRedirectToWorkspaceDomain: () => ({
    redirectToWorkspaceDomain: redirectToWorkspaceDomainMock,
  }),
}));

jest.mock('~/hooks/useNavigateApp', () => ({
  useNavigateApp: () => mockCurrentNavigate,
}));

const mockEnqueueToast = jest.fn();

jest.mock('twenty-ui/components/feedback', () => ({
  ...jest.requireActual('twenty-ui/components/feedback'),
  useToast: () => ({ enqueueToast: mockEnqueueToast }),
}));

jest.mock(
  '@/auth/sign-in-up/hooks/useHandleResendEmailVerificationToken',
  () => ({
    useHandleResendEmailVerificationToken: () => ({
      handleResendEmailVerificationToken: () => () => {},
      loading: false,
    }),
  }),
);

dynamicActivate(SOURCE_LOCALE);

const VERIFY_EMAIL_URL =
  '/verify-email?email=user%40example.com&emailVerificationToken=valid-token';

const renderVerifyEmail = (initialEntry: string) =>
  render(
    <JotaiProvider store={jotaiStore}>
      <ThemeProvider colorScheme="light">
        <I18nProvider i18n={i18n}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <VerifyEmail />
          </MemoryRouter>
        </I18nProvider>
      </ThemeProvider>
    </JotaiProvider>,
  );

describe('VerifyEmail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    resetJotaiStore();
    isOnAWorkspaceValue = false;
    mockCurrentNavigate = navigateMock;
    // The verification effect is gated on the client config having loaded.
    jotaiStore.set(clientConfigApiStatusState.atom, {
      isLoadedOnce: true,
      isLoading: false,
      isErrored: false,
      isSaved: false,
    });
  });

  it('navigates to the SignInUp page after a successful workspace-agnostic verification on the central domain', async () => {
    verifyEmailAndGetWorkspaceAgnosticTokenMock.mockResolvedValue(undefined);

    renderVerifyEmail(VERIFY_EMAIL_URL);

    await waitFor(() => {
      expect(verifyEmailAndGetWorkspaceAgnosticTokenMock).toHaveBeenCalledWith(
        'valid-token',
        'user@example.com',
      );
    });

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith(AppPath.SignInUp);
    });
    expect(mockEnqueueToast).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'success' }),
    );
  });

  it('does not hand off to the SignInUp page when the verification fails', async () => {
    verifyEmailAndGetWorkspaceAgnosticTokenMock.mockRejectedValue(
      new Error('verification failed'),
    );

    renderVerifyEmail(VERIFY_EMAIL_URL);

    await waitFor(() => {
      expect(mockEnqueueToast).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'error' }),
      );
    });
    expect(navigateMock).not.toHaveBeenCalledWith(AppPath.SignInUp);
  });

  it('keeps the workspace-scoped verification path untouched when already on a workspace', async () => {
    isOnAWorkspaceValue = true;
    verifyEmailAndGetLoginTokenMock.mockResolvedValue({
      loginToken: { token: 'login-token' },
      workspaceUrls: { subdomainUrl: 'https://foo.twenty.com/' },
    });

    renderVerifyEmail(VERIFY_EMAIL_URL);

    await waitFor(() => {
      expect(verifyEmailAndGetLoginTokenMock).toHaveBeenCalledWith(
        'valid-token',
        'user@example.com',
      );
    });

    expect(verifyEmailAndGetWorkspaceAgnosticTokenMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalledWith(AppPath.SignInUp);
  });

  it('falls back to the workspace-agnostic verification when no workspace exists yet', async () => {
    isOnAWorkspaceValue = true;
    verifyEmailAndGetLoginTokenMock.mockRejectedValue(
      new CombinedGraphQLErrors({
        errors: [
          {
            message: 'Workspace not found',
            extensions: { subCode: 'WORKSPACE_NOT_FOUND' },
          },
        ],
      }),
    );
    verifyEmailAndGetWorkspaceAgnosticTokenMock.mockResolvedValue(undefined);

    renderVerifyEmail(VERIFY_EMAIL_URL);

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith(AppPath.SignInUp);
    });
    expect(verifyEmailAndGetWorkspaceAgnosticTokenMock).toHaveBeenCalledWith(
      'valid-token',
      'user@example.com',
    );
    expect(mockEnqueueToast).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'success' }),
    );
    expect(mockEnqueueToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error' }),
    );
  });

  it('navigates with the router that signing in rebuilt', async () => {
    isOnAWorkspaceValue = true;
    verifyEmailAndGetLoginTokenMock.mockRejectedValue(
      new CombinedGraphQLErrors({
        errors: [
          {
            message: 'Workspace not found',
            extensions: { subCode: 'WORKSPACE_NOT_FOUND' },
          },
        ],
      }),
    );
    // Loading an admin user rebuilds the workspace router, and with it the navigator.
    verifyEmailAndGetWorkspaceAgnosticTokenMock.mockImplementation(async () => {
      mockCurrentNavigate = rebuiltRouterNavigateMock;
    });

    renderVerifyEmail(VERIFY_EMAIL_URL);

    await waitFor(() => {
      expect(rebuiltRouterNavigateMock).toHaveBeenCalledWith(AppPath.SignInUp);
    });
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('exchanges the login token without redirecting when already on the workspace origin', async () => {
    isOnAWorkspaceValue = true;
    verifyEmailAndGetLoginTokenMock.mockResolvedValue({
      loginToken: { token: 'login-token' },
      workspaceUrls: { subdomainUrl: `${window.location.origin}/` },
    });

    renderVerifyEmail(VERIFY_EMAIL_URL);

    await waitFor(() => {
      expect(verifyLoginTokenMock).toHaveBeenCalledWith('login-token');
    });
    expect(redirectToWorkspaceDomainMock).not.toHaveBeenCalled();
  });
});
