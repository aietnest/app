import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  ActivityIndicator,
  Platform,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Shield,
  Lock,
  User,
  Mail,
  Key,
  Eye,
  EyeOff,
  Home,
  AlertCircle,
  WifiOff,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { ANDROID_INPUT_FIX, KBV_BEHAVIOR } from '../theme/layout';
import { api } from '../services/api';
import { StudentSession } from '../services/secureSession';
import { isValidEmail } from '../utils/security';

interface StudentLoginScreenProps {
  onAuthenticated: (session: StudentSession) => void;
  onContinueOffline: () => void;
  onOpenAdminPortal: () => void;
}

export const StudentLoginScreen: React.FC<StudentLoginScreenProps> = ({
  onAuthenticated,
  onContinueOffline,
  onOpenAdminPortal,
}) => {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'login' | 'register'>('login');

  // Shared fields
  const [usn, setUsn] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Registration-only fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [branch, setBranch] = useState('Computer Science & Engineering');
  const [hostelBlock, setHostelBlock] = useState('');
  const [roomNumber, setRoomNumber] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [serverUnreachable, setServerUnreachable] = useState(false);
  const [deviceLocked, setDeviceLocked] = useState(false);
  const [resetReason, setResetReason] = useState('Changed phone / switched device');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetNotice, setResetNotice] = useState('');

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
    setServerUnreachable(false);
    setDeviceLocked(false);
    setResetNotice('');
  };

  const handleSubmit = async () => {
    setError('');
    setServerUnreachable(false);

    const rawInput = usn.trim();
    const isEmailInput = mode === 'login' && rawInput.includes('@');
    const cleanIdentifier = isEmailInput ? rawInput.toLowerCase() : rawInput.toUpperCase();

    if (mode === 'login') {
      if (isEmailInput ? !isValidEmail(cleanIdentifier) : !/^[A-Z0-9]{6,20}$/.test(cleanIdentifier)) {
        setError('Enter a valid USN (6–20 letters/numbers) or institutional email address.');
        return;
      }
    } else if (!/^[A-Z0-9]{6,20}$/.test(cleanIdentifier)) {
      setError('Enter a valid USN (6–20 letters/numbers, e.g. 1RV22CS089).');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    if (mode === 'register') {
      if (name.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      if (!isValidEmail(email.trim())) {
        setError('Please enter a valid institutional email address.');
        return;
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError('Password must be at least 8 characters and include both letters and numbers.');
        return;
      }
    }

    setIsLoading(true);
    try {
      const result =
        mode === 'login'
          ? await api.studentLogin(cleanIdentifier, password)
          : await api.studentRegister({
              usn: cleanIdentifier,
              name: name.trim(),
              email: email.trim().toLowerCase(),
              password,
              branch: branch.trim() || 'Computer Science & Engineering',
              hostelBlock: hostelBlock.trim(),
              roomNumber: roomNumber.trim(),
            });

      if (!result.ok || !result.data) {
        if (result.status === 0) {
          setServerUnreachable(true);
        }
        if (result.code === 'DEVICE_LOCKED') {
          setDeviceLocked(true);
        } else {
          setDeviceLocked(false);
        }
        setError(result.error || 'Authentication failed. Please check your credentials.');
        return;
      }

      setDeviceLocked(false);
      setResetNotice('');
      onAuthenticated(result.data);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestDeviceReset = async () => {
    setResetNotice('');
    setResetBusy(true);
    try {
      const rawInput = usn.trim();
      const identifier = rawInput.includes('@') ? rawInput.toLowerCase() : rawInput.toUpperCase();
      const res = await api.requestDeviceReset({
        identifier,
        password,
        reason: resetReason.trim() || 'Student requested device change',
      });
      if (!res.ok) {
        setError(res.error || 'Could not submit device reset request.');
        return;
      }
      setError('');
      setResetNotice(res.data?.message || 'Request submitted to Admin (AO/Warden).');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={KBV_BEHAVIOR}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingTop: Math.max(insets.top + 16, 28), paddingBottom: Math.max(insets.bottom + 24, 36) },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Brand Header */}
          <View style={styles.brandHeader}>
            <View style={styles.brandIconWrap}>
              <Image
                source={require('../../assets/alvas-logo.png')}
                style={styles.brandLogo}
                resizeMode="contain"
              />
            </View>
            <Text style={styles.brandTitle}>AIETNEST</Text>
            <Text style={styles.brandSubtitle}>AIET Hostel Management Portal</Text>
          </View>

          {/* Auth Card */}
          <View style={styles.card}>
            {/* Mode Switcher */}
            <View style={styles.modeTabs}>
              <TouchableOpacity
                style={[styles.modeTab, mode === 'login' && styles.modeTabActive]}
                onPress={() => switchMode('login')}
                activeOpacity={0.8}
              >
                <Text style={[styles.modeTabText, mode === 'login' && styles.modeTabTextActive]}>
                  Sign In
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeTab, mode === 'register' && styles.modeTabActive]}
                onPress={() => switchMode('register')}
                activeOpacity={0.8}
              >
                <Text style={[styles.modeTabText, mode === 'register' && styles.modeTabTextActive]}>
                  Create Account
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.cardHeading}>
              {mode === 'login' ? 'Student Sign In' : 'Student Registration'}
            </Text>
            <Text style={styles.cardHint}>
              {mode === 'login'
                ? 'Sign in with your USN or registered email address to access gate passes, leaves, mess, and hostel care.'
                : 'Register your personal student account. All passes and requests are securely linked to your USN.'}
            </Text>

            {/* USN (or Email on sign in) */}
            <Text style={styles.label}>{mode === 'login' ? 'USN or Email *' : 'USN *'}</Text>
            <View style={styles.inputRow}>
              <Shield size={16} color={colors.textSecondary} />
              <TextInput
                style={styles.input}
                value={usn}
                onChangeText={(t) => {
                  setUsn(t);
                  if (error) setError('');
                }}
                placeholder={mode === 'login' ? 'e.g. 1RV22CS089 or you@aiet.edu.in' : 'e.g. 1RV22CS089'}
                placeholderTextColor="#94A3B8"
                autoCapitalize={mode === 'login' ? 'none' : 'characters'}
                keyboardType={mode === 'login' ? 'email-address' : 'default'}
                autoCorrect={false}
              />
            </View>

            {mode === 'register' && (
              <>
                <Text style={styles.label}>Full Name *</Text>
                <View style={styles.inputRow}>
                  <User size={16} color={colors.textSecondary} />
                  <TextInput
                    style={styles.input}
                    value={name}
                    onChangeText={(t) => {
                      setName(t);
                      if (error) setError('');
                    }}
                    placeholder="Enter your full name"
                    placeholderTextColor="#94A3B8"
                  />
                </View>

                <Text style={styles.label}>Institutional Email *</Text>
                <View style={styles.inputRow}>
                  <Mail size={16} color={colors.textSecondary} />
                  <TextInput
                    style={styles.input}
                    value={email}
                    onChangeText={(t) => {
                      setEmail(t);
                      if (error) setError('');
                    }}
                    placeholder="student@aiet.edu.in"
                    placeholderTextColor="#94A3B8"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>

                <View style={styles.rowTwo}>
                  <View style={{ flex: 1.4, minWidth: 140 }}>
                    <Text style={styles.label}>Hostel Block</Text>
                    <View style={styles.inputRow}>
                      <TextInput
                        style={styles.input}
                        value={hostelBlock}
                        onChangeText={setHostelBlock}
                        placeholder="e.g. Cauvery B-3"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                  </View>
                  <View style={{ flex: 1, minWidth: 95 }}>
                    <Text style={styles.label}>Room No.</Text>
                    <View style={styles.inputRow}>
                      <TextInput
                        style={styles.input}
                        value={roomNumber}
                        onChangeText={setRoomNumber}
                        placeholder="e.g. B-304"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                  </View>
                </View>

                <Text style={styles.label}>Branch / Department</Text>
                <View style={styles.inputRow}>
                  <TextInput
                    style={styles.input}
                    value={branch}
                    onChangeText={setBranch}
                    placeholder="Computer Science & Engineering"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </>
            )}

            {/* Password */}
            <Text style={styles.label}>Password *</Text>
            <View style={styles.inputRow}>
              <Key size={16} color={colors.textSecondary} />
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  if (error) setError('');
                }}
                placeholder={mode === 'register' ? 'Min 8 chars, letter + number' : 'Enter your password'}
                placeholderTextColor="#94A3B8"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((prev) => !prev)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                {showPassword ? (
                  <EyeOff size={18} color={colors.textSecondary} />
                ) : (
                  <Eye size={18} color={colors.textSecondary} />
                )}
              </TouchableOpacity>
            </View>

            {mode === 'register' && (
              <View style={styles.strengthHint}>
                <CheckCircle2 size={13} color={password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password) ? '#059669' : '#94A3B8'} />
                <Text style={styles.strengthHintText}>
                  Use at least 8 characters with letters and numbers.
                </Text>
              </View>
            )}

            {!!error && (
              <View style={styles.errorBox}>
                <AlertCircle size={15} color="#DC2626" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            {!!resetNotice && (
              <View style={[styles.errorBox, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                <CheckCircle2 size={15} color="#059669" />
                <Text style={[styles.errorText, { color: '#065F46' }]}>{resetNotice}</Text>
              </View>
            )}

            {deviceLocked && mode === 'login' && (
              <View style={{ marginTop: 10, padding: 12, borderRadius: 10, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A' }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#92400E', marginBottom: 6 }}>
                  Need to switch to this device?
                </Text>
                <TextInput
                  style={[styles.input, { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#FCD34D', borderRadius: 8, paddingHorizontal: 10, height: 38, marginBottom: 8 }]}
                  value={resetReason}
                  onChangeText={setResetReason}
                  placeholder="Reason (e.g. Lost phone / new device)"
                  placeholderTextColor="#94A3B8"
                />
                <TouchableOpacity
                  style={{ backgroundColor: '#D97706', borderRadius: 8, paddingVertical: 10, alignItems: 'center', opacity: resetBusy ? 0.7 : 1 }}
                  disabled={resetBusy}
                  onPress={handleRequestDeviceReset}
                  activeOpacity={0.85}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                    {resetBusy ? 'Sending Request...' : 'Request Device Change from Admin'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={[styles.primaryBtn, isLoading && { opacity: 0.7 }]}
              onPress={handleSubmit}
              disabled={isLoading}
              activeOpacity={0.85}
            >
              {isLoading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Lock size={16} color="#FFFFFF" />
              )}
              <Text style={styles.primaryBtnText}>
                {isLoading
                  ? mode === 'login'
                    ? 'Signing In...'
                    : 'Creating Account...'
                  : mode === 'login'
                  ? 'Sign In to AIETNEST'
                  : 'Create Student Account'}
              </Text>
            </TouchableOpacity>

            {/* Offline Continuation shown ONLY when backend server cannot be reached */}
            {serverUnreachable && (
              <TouchableOpacity
                style={styles.offlineBtn}
                onPress={onContinueOffline}
                activeOpacity={0.85}
              >
                <WifiOff size={15} color="#92400E" />
                <Text style={styles.offlineBtnText}>Continue Offline (Cached Mode)</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Staff / Guard Portal Shortcut */}
          <TouchableOpacity
            style={styles.staffCard}
            onPress={onOpenAdminPortal}
            activeOpacity={0.85}
          >
            <View style={styles.staffIconBox}>
              <Shield size={18} color="#4F46E5" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.staffTitle}>Staff & Gate Security Portal</Text>
              <Text style={styles.staffSub}>Guard, Warden, SWO, HOD & AO Desk Sign In</Text>
            </View>
            <ArrowRight size={16} color="#4F46E5" />
          </TouchableOpacity>

          <Text style={styles.footerNote}>
            Protected with salted scrypt password hashing, signed session tokens, and rate limiting.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
    ...Platform.select({
      web: {
        maxWidth: 460,
        width: '100%',
        alignSelf: 'center',
      },
      default: {},
    }),
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 20,
  },
  brandIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
    overflow: 'hidden',
  },
  brandLogo: {
    width: 48,
    height: 48,
  },
  brandTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: colors.primaryDark,
    letterSpacing: 0.6,
  },
  brandSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 4,
    marginBottom: 16,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 1,
  },
  modeTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  modeTabTextActive: {
    color: colors.primary,
  },
  cardHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  cardHint: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    marginTop: 4,
    marginBottom: 14,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 5,
    marginTop: 6,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 6,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    color: colors.text,
    ...ANDROID_INPUT_FIX,
  },
  rowTwo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  strengthHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
    marginBottom: 6,
  },
  strengthHintText: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: '#991B1B',
    fontWeight: '600',
    lineHeight: 17,
  },
  primaryBtn: {
    marginTop: 14,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  offlineBtn: {
    marginTop: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  offlineBtnText: {
    color: '#92400E',
    fontSize: 13,
    fontWeight: '700',
  },
  staffCard: {
    marginTop: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  staffIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  staffTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
  },
  staffSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  footerNote: {
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 16,
    lineHeight: 16,
  },
});
