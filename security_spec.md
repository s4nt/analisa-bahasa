# Security Specification — Naskah Firestore Rules

## 1. Data Invariants
1. **Identity Isolation (User Profiles)**: A user profile at `/users/{userId}` can only be read, created, or updated by the verified authenticated user whose `request.auth.uid == userId` and `uid` matches `userId`. Listing `/users` is strictly denied to prevent PII (`email`) enumeration.
2. **Document Ownership**: A document analysis record at `/users/{userId}/documents/{docId}` cannot exist without `ownerId == userId == request.auth.uid` and `docId` matching the document path ID. Listing documents is strictly bound to `userId == request.auth.uid && resource.data.ownerId == request.auth.uid`.
3. **Referential Integrity for Q&A Messages**: A Q&A message at `/users/{userId}/documents/{docId}/messages/{messageId}` cannot be created unless the parent document `/users/{userId}/documents/{docId}` exists, belongs to `request.auth.uid`, and `message.docId == docId` and `message.ownerId == request.auth.uid`.
4. **Immutable Lineage & Server Timestamps**: `ownerId`, `docId`, `uid`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Strict Volumetric Bounds**: Every string has a strict `maxLength` matching `firebase-blueprint.json`, every array is capped in length (`keyPoints <= 25`, `topics <= 15`, `metrics <= 20`, `tables <= 10`, `sections <= 35`, `citations <= 12`), and every document ID matches `^[a-zA-Z0-9_\-]+$` (`<= 128` chars).

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Shadow Field Injection on Profile Create**: `{ uid: "u1", displayName: "A", email: "a@b.com", photoUrl: "", themePreference: "auto", createdAt: serverTimestamp, updatedAt: serverTimestamp, isAdmin: true }` -> Rejected by `hasOnly(...)`.
2. **Cross-User Profile Read**: Authenticated as `u2`, `get(/users/u1)` -> Rejected by `isOwner(userId)`.
3. **PII Collection Enumeration**: Authenticated as `u1`, `list(/users)` -> Rejected by `allow list: if false`.
4. **Unverified Email Write**: Authenticated with `email_verified: false`, write to `/users/u1/documents/d1` -> Rejected by `isVerifiedUser()`.
5. **Owner Spoofing on Document Create**: Authenticated as `u1`, create `/users/u1/documents/d1` with `ownerId: "u2"` -> Rejected by `data.ownerId == request.auth.uid`.
6. **Oversized Document ID Poisoning**: Create `/users/u1/documents/${"a".repeat(200)}` -> Rejected by `isValidId(docId)`.
7. **Invalid File Type Injection**: Document with `fileType: "exe"` -> Rejected by `data.fileType in ['pdf', 'docx', 'xlsx', 'pptx']`.
8. **Client-Forged Timestamp**: Create document with `createdAt: Timestamp(2020-01-01)` -> Rejected by `data.createdAt == request.time`.
9. **Immutable Field Mutation on Update**: Update `/users/u1/documents/d1` changing `ownerId` or `createdAt` -> Rejected by `affectedKeys().hasOnly(['title', 'starred', 'updatedAt'])`.
10. **Unbounded Array / Wrong Element Type**: Create document with `keyPoints: [12345]` or `keyPoints` length `> 25` -> Rejected by Total Array Guarding.
11. **Orphaned Q&A Message**: Create `/users/u1/documents/nonexistent/messages/m1` -> Rejected by `exists(...)` parent check.
12. **Cross-Tenant List Query**: Authenticated as `u2`, `list(/users/u1/documents)` -> Rejected by `isOwner(userId)` and `resource.data.ownerId == request.auth.uid`.
