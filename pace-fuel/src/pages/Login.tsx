import React from 'react';
import { motion } from 'motion/react';
import { LogIn, Zap, Target, Activity, Trophy, UserCircle, Mail, KeyRound, Wifi, Sparkles, ChevronDown } from 'lucide-react';
import {
  auth,
  googleProvider,
  signInWithPopup,
  isNativePlatform,
  isFirebaseConfigured,
  signInAnonymously,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithLocalDemo,
} from '../firebase';
import { clearGeminiApiKey, getConfiguredGeminiApiKey, getGeminiApiKeyValidationError, getGeminiKeySource, saveGeminiApiKey } from '../lib/runtimeConfig';

const features = [
  { icon: Zap, text: "Metabolic Precision", sub: "Fueling tailored to your specific training load." },
  { icon: Target, text: "Macro Optimization", sub: "Dynamic targets that shift with your goals." },
  { icon: Activity, text: "Real-time Recovery", sub: "Track hydration and mindset for peak output." }
];

export default function Login() {
  const [error, setError] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [isSignUp, setIsSignUp] = React.useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = React.useState('');
  const [geminiStatus, setGeminiStatus] = React.useState<string | null>(null);
  const [geminiKeySource, setGeminiKeySource] = React.useState(getGeminiKeySource());
  const [showAiSetup, setShowAiSetup] = React.useState(false);

  React.useEffect(() => {
    if (getGeminiKeySource() === 'stored') {
      setGeminiKeyInput(getConfiguredGeminiApiKey());
    }
  }, []);

  const refreshGeminiKeyState = () => {
    const source = getGeminiKeySource();
    setGeminiKeySource(source);
    if (source !== 'stored') {
      setGeminiKeyInput('');
    }
  };

  const handleSaveGeminiKey = () => {
    const validationError = getGeminiApiKeyValidationError(geminiKeyInput);
    if (validationError) {
      setGeminiStatus(validationError);
      return;
    }

    saveGeminiApiKey(geminiKeyInput);
    refreshGeminiKeyState();
    setGeminiStatus(geminiKeyInput.trim() ? 'Gemini key saved on this device. AI search and chat can use live responses now.' : 'Stored Gemini key removed. The app will use bundled config or offline mode.');
  };

  const handleClearGeminiKey = () => {
    clearGeminiApiKey();
    refreshGeminiKeyState();
    setGeminiStatus('Stored Gemini key removed. The app will use bundled config or offline mode.');
  };

  const getAuthErrorMessage = (error: any, fallback: string) => {
    switch (error?.code) {
      case 'auth/operation-not-allowed':
        return "This Firebase project does not have that login method enabled. Turn on Email/Password or Anonymous in Firebase Console > Authentication > Sign-in method.";
      case 'auth/network-request-failed':
        return "Network request failed. Check the device connection and try again.";
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/invalid-login-credentials':
        return "Those login credentials were rejected. Check the email and password and try again.";
      case 'auth/user-not-found':
        return "No account was found with that email. Use Sign Up to create it first.";
      case 'auth/email-already-in-use':
        return "That email already has an account. Switch to Sign In instead.";
      case 'auth/too-many-requests':
        return "Firebase temporarily blocked more attempts from this device. Wait a moment and try again.";
      default:
        return error?.message || fallback;
    }
  };

  const setCachedProfileFlag = (uid: string | undefined, exists: boolean) => {
    if (!uid || typeof window === 'undefined') {
      return;
    }
    window.localStorage.setItem(`pacefuel_has_profile_${uid}`, String(exists));
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError("Please enter email and password");
      return;
    }
    try {
      setError(null);
      setIsLoading(true);
      if (isSignUp) {
        await createUserWithEmailAndPassword(auth, email, password);
        setCachedProfileFlag(auth.currentUser?.uid, false);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (error: any) {
      console.error("Email auth failed:", error);
      setError(getAuthErrorMessage(error, "Authentication failed."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGuestLogin = async () => {
    try {
      setError(null);
      setIsLoading(true);
      await signInAnonymously(auth);
      const guestUid = auth.currentUser?.uid;
      if (guestUid && typeof window !== 'undefined') {
        const cacheKey = `pacefuel_has_profile_${guestUid}`;
        if (window.localStorage.getItem(cacheKey) === null) {
          setCachedProfileFlag(guestUid, false);
        }
      }
    } catch (error: any) {
      console.error("Guest login failed:", error);
      setError(getAuthErrorMessage(error, "Failed to sign in as guest."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    try {
      setError(null);
      setIsLoading(true);
      await signInWithLocalDemo(true);
      setCachedProfileFlag(auth.currentUser?.uid, true);
    } catch (error: any) {
      console.error("Demo login failed:", error);
      setError(error?.message || "Failed to launch demo mode.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async () => {
    if (isNativePlatform) {
      setError("Google popup sign-in is not supported inside the Android APK yet. Use Email/Password or Guest login for Firebase access.");
      return;
    }

    try {
      setError(null);
      setIsLoading(true);
      await signInWithPopup(auth, googleProvider);
    } catch (error: any) {
      console.error("Login failed:", error);
      if (error.code === 'auth/unauthorized-domain') {
        setError("This domain is not authorized for Firebase Auth. Please add it in the Firebase Console under Authentication > Settings > Authorized domains.");
      } else if (error.code === 'auth/popup-closed-by-user') {
        setError("Login popup was closed before completing. Please try again.");
      } else {
        setError(getAuthErrorMessage(error, "Failed to sign in with Google. Please try again."));
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col md:flex-row">
      {/* Left Side: Visual & Brand (Compact top banner on mobile, sticky full-height on desktop) */}
      <div className="relative w-full md:w-1/2 h-[18vh] min-h-[130px] md:h-screen md:sticky md:top-0 bg-[#111] overflow-hidden shrink-0">
        <motion.div 
          initial={{ scale: 1.05, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 1.2, ease: "easeOut" }}
          className="absolute inset-0"
        >
          <img 
            src="https://images.unsplash.com/photo-1541534741688-6078c6bfb5c5?auto=format&fit=crop&q=80&w=1200" 
            alt="Elite Fueling" 
            className="w-full h-full object-cover opacity-75 grayscale-[0.15]"
            referrerPolicy="no-referrer"
            loading="eager"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#111] via-[#111]/40 to-transparent" />
        </motion.div>

        <div className="absolute inset-0 p-4 md:p-12 lg:p-14 flex flex-col justify-end">
          <motion.div
            initial={{ x: -24, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ delay: 0.2, duration: 0.7 }}
            className="flex md:block items-center gap-3"
          >
            <img
              src="/app-logo.png"
              alt="Pace Fuel logo"
              className="h-11 w-11 rounded-2xl object-cover border border-white/20 shadow-2xl shadow-black/40 md:mb-5 md:h-16 md:w-16 shrink-0"
            />
            <div>
              <p className="font-label text-primary text-[9px] md:text-xs font-bold uppercase tracking-[0.35em] mb-0.5 md:mb-3">
                The Athlete's Edge
              </p>
              <h1 className="font-headline text-2xl sm:text-3xl md:text-7xl font-black text-white italic leading-[0.9] tracking-tighter md:mb-6">
                PACE <span className="md:hidden">FUEL</span><span className="hidden md:inline"><br />FUEL</span>
              </h1>
            </div>
            <div className="hidden sm:flex items-center gap-3 text-white/85 font-body text-xs md:text-sm bg-white/10 backdrop-blur-md px-3.5 py-2.5 rounded-xl border border-white/10 w-fit mt-2">
              <Trophy className="w-4 h-4 text-primary shrink-0" />
              <span className="font-medium">Optimized for 10,000+ Elite Athletes</span>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Right Side: Feature Highlights + Clean Login */}
      <div className="w-full md:w-1/2 md:min-h-screen flex flex-col justify-start md:justify-center px-5 py-4 md:px-10 lg:px-16 md:py-8 bg-background relative">
        <div className="max-w-md mx-auto w-full space-y-3.5 md:space-y-5 z-10">
          <div className="space-y-0.5">
            <h2 className="font-headline text-xl md:text-3xl font-black text-on-surface tracking-tight">
              Start Your Engine
            </h2>
            <p className="text-outline font-body text-xs md:text-sm">
              Fueling, training, and recovery in one system.
            </p>
          </div>

          {/* Compact 3 Feature Points Above Login (3-col even on mobile so login stays visible!) */}
          <div className="grid grid-cols-3 gap-2">
            {features.map((feature, i) => (
              <div
                key={i}
                className="flex flex-col items-start gap-1 p-2.5 md:p-3 rounded-xl md:rounded-2xl bg-surface-container-low border border-surface-container"
              >
                <div className="p-1.5 md:p-2 bg-primary/10 rounded-lg md:rounded-xl text-primary shrink-0">
                  <feature.icon className="w-3.5 h-3.5 md:w-4 md:h-4" />
                </div>
                <div className="min-w-0">
                  <p className="font-headline font-bold text-on-surface text-[11px] md:text-xs leading-tight">{feature.text}</p>
                  <p className="hidden md:block text-[11px] text-outline font-body leading-snug mt-0.5 line-clamp-2">{feature.sub}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3.5 pt-2 border-t border-surface-container">
            {error && (
              <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-2xl text-red-500 text-xs font-body text-center shadow-sm">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={isLoading}
              className="w-full bg-on-surface text-white font-headline font-bold py-3.5 px-4 rounded-2xl flex items-center justify-between shadow-md hover:bg-primary transition-all duration-300 disabled:opacity-70"
            >
              <span className="flex items-center gap-3">
                <Sparkles className="w-4 h-4 text-primary shrink-0" />
                <span className="text-left">
                  <span className="block text-sm leading-tight">Launch Demo Athlete</span>
                  <span className="block text-[11px] font-body font-normal text-white/75">
                    {isFirebaseConfigured ? 'Instant preview with sample Indian meals & workouts' : 'Local Device Mode — works offline'}
                  </span>
                </span>
              </span>
              <span className="text-[10px] uppercase tracking-widest font-label bg-white/15 px-2.5 py-1 rounded-full shrink-0">
                Instant
              </span>
            </button>

            <form onSubmit={handleEmailAuth} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input 
                  type="email" 
                  placeholder="Email address" 
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl bg-surface-container-low border border-surface-container focus:border-primary focus:ring-1 focus:ring-primary outline-none font-body text-sm text-on-surface"
                />
                <input 
                  type="password" 
                  placeholder="Password" 
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl bg-surface-container-low border border-surface-container focus:border-primary focus:ring-1 focus:ring-primary outline-none font-body text-sm text-on-surface"
                />
              </div>
              <button 
                type="submit"
                disabled={isLoading}
                className="w-full bg-primary text-on-primary font-headline font-bold py-3.5 rounded-2xl flex items-center justify-center gap-2.5 shadow-lg shadow-primary/20 hover:opacity-90 transition-all duration-300 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <Mail className="w-4 h-4" />
                    <span className="text-sm">{isSignUp ? "Create Account" : "Sign In with Email"}</span>
                  </>
                )}
              </button>
            </form>

            <div className="flex items-center justify-between text-xs">
              <button 
                type="button"
                onClick={() => setIsSignUp(!isSignUp)}
                className="text-outline hover:text-primary transition-colors font-bold uppercase tracking-wider text-[11px]"
              >
                {isSignUp ? "Already have an account? Sign In" : "Need an account? Sign Up"}
              </button>
              <span className="text-outline text-[10px] uppercase tracking-widest font-bold">or continue with</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button 
                type="button"
                onClick={handleLogin}
                disabled={isLoading || isNativePlatform}
                className="w-full bg-surface-container-low border border-surface-container text-on-surface font-headline font-bold py-3 rounded-2xl flex items-center justify-center gap-2 hover:bg-primary hover:text-on-primary hover:border-primary transition-all duration-300 group disabled:opacity-70 disabled:cursor-not-allowed"
              >
                <LogIn className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                <span className="text-sm">{isNativePlatform ? 'Google (Web)' : 'Google'}</span>
              </button>

              <button 
                type="button"
                onClick={handleGuestLogin}
                disabled={isLoading}
                className="w-full bg-surface-container-low border border-surface-container text-on-surface font-headline font-bold py-3 rounded-2xl flex items-center justify-center gap-2 hover:bg-surface-container transition-all duration-300 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                <UserCircle className="w-4 h-4" />
                <span className="text-sm">Guest</span>
              </button>
            </div>

            {/* Collapsible Optional Gemini AI Setup */}
            <div className="rounded-2xl border border-surface-container bg-surface-container-low overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAiSetup(!showAiSetup)}
                className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-surface/60 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Wifi className="w-4 h-4 text-primary" />
                  <span className="font-headline font-bold text-xs text-on-surface">
                    Gemini AI Setup (Optional)
                  </span>
                  <span className="text-[9px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                    {geminiKeySource === 'stored' ? 'Device Key' : geminiKeySource === 'bundled' ? 'Bundled' : 'Offline Mode'}
                  </span>
                </span>
                <ChevronDown className={`w-4 h-4 text-outline transition-transform ${showAiSetup ? 'rotate-180' : ''}`} />
              </button>

              {showAiSetup && (
                <div className="px-4 pb-4 pt-1 space-y-2.5 border-t border-surface-container">
                  <p className="text-[11px] text-outline font-body leading-relaxed">
                    Paste a Gemini API key from Google AI Studio to enable live AI food photo analysis &amp; coaching. Stored only on this device.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      placeholder="Paste Gemini API key"
                      aria-label="Gemini API key"
                      value={geminiKeyInput}
                      onChange={(e) => setGeminiKeyInput(e.target.value)}
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-surface border border-surface-container focus:border-primary focus:ring-1 focus:ring-primary outline-none font-body text-xs text-on-surface"
                    />
                    <button
                      type="button"
                      onClick={handleSaveGeminiKey}
                      aria-label="Save Gemini API key"
                      className="px-3.5 py-2.5 rounded-xl bg-primary text-on-primary font-headline font-bold shadow-sm"
                    >
                      <KeyRound className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[10px] text-outline font-body">
                      {geminiStatus || 'Clear it anytime.'}
                    </p>
                    <button
                      type="button"
                      onClick={handleClearGeminiKey}
                      className="text-[10px] text-outline hover:text-primary transition-colors font-bold uppercase tracking-wider shrink-0"
                    >
                      Clear Key
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Decorative Element */}
        <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none hidden md:block">
          <Zap className="w-72 h-72 text-primary" />
        </div>
      </div>
    </div>
  );
}
