const GUEST_ACTOR_STORAGE_KEY = 'ky_uc_giang_sinh_guest_v1';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GuestActor {
  uid: string;
  displayName: string;
  email: string;
}

export function toDbUuidOrNull(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

function createRandomGuestActor(): GuestActor {
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `guest-${crypto.randomUUID().slice(0, 8)}`
      : `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    uid: randomId,
    displayName: `Khách #${randomSuffix}`,
    email: '',
  };
}

export function getOrCreateGuestActor(): GuestActor {
  if (typeof window === 'undefined') {
    return createRandomGuestActor();
  }

  try {
    const raw = window.localStorage.getItem(GUEST_ACTOR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GuestActor>;
      if (
        typeof parsed.uid === 'string' &&
        parsed.uid.trim().length > 0 &&
        typeof parsed.displayName === 'string' &&
        parsed.displayName.trim().length > 0
      ) {
        return {
          uid: parsed.uid.slice(0, 64),
          displayName: parsed.displayName.slice(0, 80),
          email: '',
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }

  const created = createRandomGuestActor();
  try {
    window.localStorage.setItem(GUEST_ACTOR_STORAGE_KEY, JSON.stringify(created));
  } catch {
    // Ignore storage write errors
  }
  return created;
}
