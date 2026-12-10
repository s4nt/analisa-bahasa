/**
 * Security Rule Verification Suite (Dirty Dozen Specification)
 * Reference specification for @firebase/rules-unit-testing against firestore.rules.
 */

export const DIRTY_DOZEN_CASES = [
  {
    name: '1. Shadow Field Injection on Profile Create',
    path: '/users/user_1',
    operation: 'create',
    auth: { uid: 'user_1', token: { email_verified: true } },
    payload: {
      uid: 'user_1',
      displayName: 'Budi',
      email: 'budi@example.com',
      photoUrl: '',
      themePreference: 'auto',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Cross-User Profile Read',
    path: '/users/user_1',
    operation: 'get',
    auth: { uid: 'user_2', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. PII Collection Enumeration',
    path: '/users',
    operation: 'list',
    auth: { uid: 'user_1', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Unverified Email Write',
    path: '/users/user_1/documents/doc_1',
    operation: 'create',
    auth: { uid: 'user_1', token: { email_verified: false } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Owner Spoofing on Document Create',
    path: '/users/user_1/documents/doc_1',
    operation: 'create',
    auth: { uid: 'user_1', token: { email_verified: true } },
    payload: { docId: 'doc_1', ownerId: 'user_2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Oversized Document ID Poisoning',
    path: `/users/user_1/documents/${'x'.repeat(200)}`,
    operation: 'create',
    auth: { uid: 'user_1', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Invalid File Type Injection',
    path: '/users/user_1/documents/doc_1',
    operation: 'create',
    auth: { uid: 'user_1', token: { email_verified: true } },
    payload: { fileType: 'exe' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Client-Forged Timestamp',
    path: '/users/user_1/documents/doc_1',
    operation: 'create',
    auth: { uid: 'user_1', token: { email_verified: true } },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Immutable Field Mutation on Update',
    path: '/users/user_1/documents/doc_1',
    operation: 'update',
    auth: { uid: 'user_1', token: { email_verified: true } },
    payload: { ownerId: 'user_2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Unbounded Array / Wrong Element Type',
    path: '/users/user_1/documents/doc_1',
    operation: 'create',
    auth: { uid: 'user_1', token: { email_verified: true } },
    payload: { keyPoints: [12345] },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Orphaned Q&A Message',
    path: '/users/user_1/documents/missing_doc/messages/msg_1',
    operation: 'create',
    auth: { uid: 'user_1', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Cross-Tenant List Query',
    path: '/users/user_1/documents',
    operation: 'list',
    auth: { uid: 'user_2', token: { email_verified: true } },
    expected: 'PERMISSION_DENIED',
  },
] as const;
