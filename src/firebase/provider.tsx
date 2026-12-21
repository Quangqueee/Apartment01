"use client";

import React, {
  createContext,
  useContext,
  ReactNode,
  useMemo,
  useState,
  useEffect,
} from "react";
import { FirebaseApp } from "firebase/app";
import { Firestore } from "firebase/firestore";
import { Auth, User, onAuthStateChanged } from "firebase/auth";
import { FirebaseErrorListener } from "@/components/FirebaseErrorListener";
import { GA_MEASUREMENT_ID } from "@/lib/constants";

import { firebaseApp, auth, db as firestore } from "./app";

interface FirebaseProviderProps {
  children: ReactNode;
}

interface UserAuthState {
  user: User | null;
  isUserLoading: boolean;
  userError: Error | null;
}

export interface FirebaseContextState {
  areServicesAvailable: boolean;
  firebaseApp: FirebaseApp | null;
  firestore: Firestore | null;
  auth: Auth | null;
  user: User | null;
  isUserLoading: boolean;
  userError: Error | null;
}

export interface FirebaseServicesAndUser {
  firebaseApp: FirebaseApp;
  firestore: Firestore;
  auth: Auth;
  user: User | null;
  isUserLoading: boolean;
  userError: Error | null;
}

export interface UserHookResult {
  user: User | null;
  isUserLoading: boolean;
  userError: Error | null;
}

const DEFAULT_FIREBASE_CONTEXT: FirebaseContextState = {
  areServicesAvailable: !!(firebaseApp && firestore && auth),
  firebaseApp: firebaseApp ?? null,
  firestore: firestore ?? null,
  auth: auth ?? null,
  user: null,
  isUserLoading: true,
  userError: null,
};

export const FirebaseContext = createContext<FirebaseContextState>(
  DEFAULT_FIREBASE_CONTEXT,
);

export const FirebaseProvider: React.FC<FirebaseProviderProps> = ({
  children,
}) => {
  const [userAuthState, setUserAuthState] = useState<UserAuthState>({
    user: null,
    isUserLoading: true,
    userError: null,
  });

  useEffect(() => {
    if (!auth) {
      setUserAuthState({
        user: null,
        isUserLoading: false,
        userError: new Error("Auth service not provided."),
      });
      return;
    }

    setUserAuthState((prev) => ({ ...prev, isUserLoading: true }));

    const unsubscribe = onAuthStateChanged(
      auth,
      (firebaseUser) => {
        setUserAuthState({
          user: firebaseUser,
          isUserLoading: false,
          userError: null,
        });
      },
      (error) => {
        console.error("FirebaseProvider: onAuthStateChanged error:", error);
        setUserAuthState({
          user: null,
          isUserLoading: false,
          userError: error,
        });
      },
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    // Skip Firebase Analytics when @next/third-parties GoogleAnalytics already loads GA4 in RootLayout.
    if (!firebaseApp || typeof window === "undefined" || GA_MEASUREMENT_ID) return;
    let cancelled = false;
    void import("firebase/analytics")
      .then(async ({ isSupported, getAnalytics }) => {
        if (cancelled) return;
        if (await isSupported()) {
          getAnalytics(firebaseApp);
        }
      })
      .catch((err) => {
        console.warn("FirebaseProvider: Analytics initialization skipped:", err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const contextValue = useMemo((): FirebaseContextState => {
    const servicesAvailable = !!(firebaseApp && firestore && auth);

    return {
      areServicesAvailable: servicesAvailable,
      firebaseApp: servicesAvailable ? firebaseApp : null,
      firestore: servicesAvailable ? firestore : null,
      auth: servicesAvailable ? auth : null,
      user: userAuthState.user,
      isUserLoading: userAuthState.isUserLoading,
      userError: userAuthState.userError,
    };
  }, [userAuthState]);

  return (
    <FirebaseContext.Provider value={contextValue}>
      <FirebaseErrorListener />
      {children}
    </FirebaseContext.Provider>
  );
};

export const useFirebase = (): FirebaseServicesAndUser => {
  const context = useContext(FirebaseContext);

  if (
    !context.areServicesAvailable ||
    !context.firebaseApp ||
    !context.firestore ||
    !context.auth
  ) {
    throw new Error(
      "Firebase core services not available. Vui lòng kiểm tra lại cấu hình khởi tạo Firebase.",
    );
  }

  return {
    firebaseApp: context.firebaseApp,
    firestore: context.firestore,
    auth: context.auth,
    user: context.user,
    isUserLoading: context.isUserLoading,
    userError: context.userError,
  };
};

export const useAuth = (): Auth => {
  const { auth } = useFirebase();
  return auth;
};

export const useFirestore = (): Firestore => {
  const { firestore } = useFirebase();
  return firestore;
};

export const useFirebaseApp = (): FirebaseApp => {
  const { firebaseApp } = useFirebase();
  return firebaseApp;
};

export const useUser = (): UserHookResult => {
  const { user, isUserLoading, userError } = useFirebase();
  return { user, isUserLoading, userError };
};
