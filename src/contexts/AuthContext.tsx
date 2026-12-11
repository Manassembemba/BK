import React, { createContext, useContext, useEffect, useState } from 'react'
import { User } from '@supabase/supabase-js'
import toast from 'react-hot-toast'
import { supabase, supabaseAuth } from '../lib/supabase'
import { Profile } from '../lib/types'

interface AuthContextType {
  user: User | null
  profile: Profile | null
  loading: boolean
  error: string | null
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchProfile = async (userId: string) => {
    try {
      const { data, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()

      if (profileError || !data) {
        const msg = 'Profil utilisateur introuvable dans gestappart.profiles. Contactez un administrateur.'
        setError(msg)
        setProfile(null)
        toast.error(msg)
        return
      }

      if (!data.is_active) {
        const msg = 'Votre compte est désactivé. Contactez un administrateur.'
        setError(msg)
        setProfile(null)
        toast.error(msg)
        return
      }

      setError(null)
      setProfile(data as Profile)
    } catch (err) {
      const msg = 'Erreur lors du chargement du profil utilisateur.'
      setError(msg)
      setProfile(null)
      toast.error(msg)
    }
  }

  useEffect(() => {
    let mounted = true

    const initAuth = async () => {
      try {
        const { data: { session } } = await supabaseAuth.auth.getSession()
        if (!mounted) return

        const currentUser = session?.user ?? null
        setUser(currentUser)
        if (currentUser) {
          await fetchProfile(currentUser.id)
        }
      } finally {
        if (mounted) {
          setLoading(false)
        }
      }
    }

    initAuth()

    const { data: { subscription } } = supabaseAuth.auth.onAuthStateChange(
      async (_event, session) => {
        if (!mounted) return
        const currentUser = session?.user ?? null
        setUser(currentUser)

        if (currentUser) {
          await fetchProfile(currentUser.id)
        } else {
          setProfile(null)
          setError(null)
        }
        setLoading(false)
      }
    )

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  const signIn = async (email: string, password: string) => {
    setError(null)
    const { data, error: signInError } = await supabaseAuth.auth.signInWithPassword({
      email,
      password,
    })
    if (signInError) {
      return { error: signInError }
    }
    if (data.user) {
      await fetchProfile(data.user.id)
    }
    return { error: null }
  }

  const signOut = async () => {
    await supabaseAuth.auth.signOut()
    setUser(null)
    setProfile(null)
    setError(null)
  }

  return (
    <AuthContext.Provider value={{ user, profile, loading, error, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
