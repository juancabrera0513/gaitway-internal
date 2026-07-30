import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import {
  isAllowedKioskEmail,
  isInternalRole,
  normalizeEmail,
} from "../config/accessControl";
import { AuthContext } from "./authContextValue";

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  async function loadProfile(userId) {
    if (!userId) {
      setProfile(null);
      return null;
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, role, is_active, can_manage_user_access")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      console.error("Error loading profile:", error);
      setProfile(null);
      return null;
    }

    setProfile(data);
    return data;
  }

  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      try {
        setLoading(true);

        const { data, error } = await supabase.auth.getSession();

        if (!isMounted) return;

        if (error) {
          console.error("Error getting session:", error);
          setSession(null);
          setProfile(null);
          return;
        }

        const currentSession = data?.session ?? null;

        setSession(currentSession);

        if (currentSession?.user?.id) {
          loadProfile(currentSession.user.id);
        } else {
          setProfile(null);
        }
      } catch (error) {
        console.error("Unexpected auth error:", error);
        setSession(null);
        setProfile(null);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);

      if (newSession?.user?.id) {
        loadProfile(newSession.user.id);
      } else {
        setProfile(null);
      }

      setLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  async function signOut() {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    window.location.href = "/login";
  }

  const value = useMemo(
    () => {
      const user = session?.user ?? null;
      const userEmail = normalizeEmail(user?.email);
      const isAuthenticated = Boolean(user);
      const isAdmin = profile?.role === "admin";
      const isStaff = isInternalRole(profile?.role);
      const canManageUserAccess = profile?.can_manage_user_access === true;
      const isKioskUser = isAllowedKioskEmail(userEmail);

      return {
        session,
        user,
        userEmail,
        profile,
        loading,
        isAuthenticated,
        isAdmin,
        isStaff,
        canManageUserAccess,
        isKioskUser,
        canAccessInternal: isAuthenticated && isStaff && !isKioskUser,
        canAccessKiosk: isAuthenticated && (isStaff || isKioskUser),
        signOut,
        refreshProfile: () => loadProfile(user?.id),
      };
    },
    [session, profile, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

