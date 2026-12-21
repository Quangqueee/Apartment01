"use client";
import { watchDoc, watchQuery } from "@/lib/firestore-listener";
import { createContext, useContext, useEffect, useState, useMemo, useRef } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import {
  collection,
  doc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";
import { auth, db } from "@/firebase/app";
import { mergeFavoriteIds } from "@/lib/favorites";
import {
  getGuestFavoriteIds,
  GUEST_FAVORITES_EVENT,
  GUEST_FAVORITES_STORAGE_KEY,
  syncGuestFavoritesToFirestore,
} from "@/lib/favorites-client";

export type UserRole =
  | "user"
  | "collaborator"
  | "admin"
  | "landlord"
  | "director"
  | "agent";

export type UserData = {
  uid?: string;
  email?: string;
  displayName?: string;
  photoURL?: string;
  phoneNumber?: string;
  preferredDistrict?: string;
  preferredDistricts?: string[];
  preferredCategories?: string[];
  preferredRoomTypes?: string[];
  preferredBudget?: string;
  preferredMoveInDate?: string;
  preferredAmenities?: string[];
  preferenceNotes?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  dob?: string;
  gender?: string;
  interests?: string;
  favorites?: string[];
  role?: UserRole;
  landlordApprovalStatus?: "pending" | "approved" | "rejected";
  lastActiveAt?: { seconds: number; nanoseconds?: number } | string | number | null;
};

type AuthContextValue = {
  user: User | null;
  userData: UserData | null;
  favoriteIds: string[];
  favoritesReady: boolean;
  loading: boolean;
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  userData: null,
  favoriteIds: [],
  favoritesReady: false,
  loading: true,
});

function isPermissionDeniedError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code || "";
  const message = (error as { message?: string } | null)?.message || "";
  return (
    code === "permission-denied" ||
    code === "unauthenticated" ||
    /missing or insufficient permissions/i.test(message)
  );
}

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<UserData | null>(null);
  const [subcollectionFavoriteIds, setSubcollectionFavoriteIds] = useState<
    string[]
  >([]);
  const [subcollectionReady, setSubcollectionReady] = useState(false);
  const [guestFavoriteIds, setGuestFavoriteIds] = useState<string[]>([]);
  const [guestFavoritesLoaded, setGuestFavoritesLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const syncedGuestUidRef = useRef<string | null>(null);

  useEffect(() => {
    const syncLocalFavorites = () => {
      setGuestFavoriteIds(getGuestFavoriteIds());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === GUEST_FAVORITES_STORAGE_KEY || event.key === null) {
        syncLocalFavorites();
      }
    };
    syncLocalFavorites();
    setGuestFavoritesLoaded(true);
    window.addEventListener(GUEST_FAVORITES_EVENT, syncLocalFavorites);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(GUEST_FAVORITES_EVENT, syncLocalFavorites);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  useEffect(() => {
    let unsubscribeUserDoc: (() => void) | null = null;
    let unsubscribeFavorites: (() => void) | null = null;
    let activityInterval: NodeJS.Timeout | null = null;

    const cleanupListeners = () => {
      if (unsubscribeUserDoc) {
        unsubscribeUserDoc();
        unsubscribeUserDoc = null;
      }
      if (unsubscribeFavorites) {
        unsubscribeFavorites();
        unsubscribeFavorites = null;
      }
      if (activityInterval) {
        clearInterval(activityInterval);
        activityInterval = null;
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      cleanupListeners();
      setUser(currentUser);
      setUserData(null);

      if (currentUser) {
        setLoading(true);
        const uid = currentUser.uid;
        if (syncedGuestUidRef.current !== uid) {
          syncedGuestUidRef.current = uid;
          void syncGuestFavoritesToFirestore({
            uid,
            email: currentUser.email,
            displayName: currentUser.displayName,
          }).catch((error) => {
            syncedGuestUidRef.current = null;
            console.warn("syncGuestFavoritesToFirestore:", error);
          });
        }
        const userDocRef = doc(db, "users", uid);
        setSubcollectionReady(false);
        setSubcollectionFavoriteIds([]);
        let activityStarted = false;

        const updateActivity = async () => {
          if (!auth.currentUser || auth.currentUser.uid !== uid) return;
          try {
            await updateDoc(userDocRef, {
              lastActiveAt: serverTimestamp(),
            });
          } catch (error) {
            // Bỏ qua lỗi permission-denied / not-found khi đang đăng xuất hoặc hồ sơ chưa kịp khởi tạo
            if (
              !auth.currentUser ||
              isPermissionDeniedError(error) ||
              (error as { code?: string } | null)?.code === "not-found"
            ) {
              return;
            }
            console.warn("Không thể cập nhật lastActiveAt:", error);
          }
        };

        // 1. Lắng nghe dữ liệu User
        unsubscribeUserDoc = watchDoc(
          userDocRef,
          (docSnap) => {
            if (docSnap.exists()) {
              setUserData(docSnap.data() as UserData);
              if (!activityStarted) {
                activityStarted = true;
                void updateActivity();
                activityInterval = setInterval(updateActivity, 15 * 60 * 1000);
              }
            } else {
              setUserData(null);
            }
            setLoading(false);
          },
          (error) => {
            if (!auth.currentUser || isPermissionDeniedError(error)) {
              setUserData(null);
              setLoading(false);
              return;
            }
            console.warn("Auth Snapshot Error:", error);
            setUserData(null);
            setLoading(false);
          },
        );

        unsubscribeFavorites = watchQuery(
          collection(db, "users", uid, "favorites"),
          (favSnap) => {
            setSubcollectionFavoriteIds(
              favSnap.docs.map((favDoc) => favDoc.id),
            );
            setSubcollectionReady(true);
          },
          (error) => {
            if (!auth.currentUser || isPermissionDeniedError(error)) {
              setSubcollectionFavoriteIds([]);
              setSubcollectionReady(true);
              return;
            }
            console.warn("Favorites Snapshot Error:", error);
            setSubcollectionReady(true);
          },
        );
      } else {
        syncedGuestUidRef.current = null;
        setUserData(null);
        setSubcollectionFavoriteIds([]);
        setSubcollectionReady(true);
        setLoading(false);
      }
    });

    return () => {
      unsubscribe();
      cleanupListeners();
    };
  }, []);

  const favoriteIds = useMemo(
    () =>
      user
        ? mergeFavoriteIds(userData?.favorites, [
            ...subcollectionFavoriteIds,
            ...guestFavoriteIds,
          ])
        : guestFavoriteIds,
    [user, userData?.favorites, subcollectionFavoriteIds, guestFavoriteIds],
  );
  const favoritesReady =
    !loading && (user ? subcollectionReady : guestFavoritesLoaded);

  const value = useMemo(
    () => ({ user, userData, favoriteIds, favoritesReady, loading }),
    [user, userData, favoriteIds, favoritesReady, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
