import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Image,
  Alert,
  Platform,
  Vibration,
  Modal,
  ActivityIndicator,
  Pressable,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import {
  User,
  Mail,
  Phone,
  Shield,
  Home,
  BookOpen,
  Camera,
  Save,
  CheckCircle2,
  Lock,
  RefreshCcw,
  Sparkles,
  Smartphone,
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  FileText,
  ChevronRight,
  Image as ImageIcon,
  Trash2,
  X,
  Upload,
  Key,
  LogOut,
} from 'lucide-react-native';
import { Header } from '../components/Header';
import { colors } from '../theme/colors';
import { ANDROID_INPUT_FIX, ICON_HIT_SLOP, KBV_BEHAVIOR, MONO_FONT } from '../theme/layout';
import { UserProfile } from '../types';
import { StorageService } from '../services/storage';
import { api } from '../services/api';
import { SecureSessionService } from '../services/secureSession';

export const ProfileScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [name, setName] = useState('');
  const [usn, setUsn] = useState('');
  const [branch, setBranch] = useState('');
  const [mail, setMail] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [guardianContact, setGuardianContact] = useState('');
  const [hostelBlock, setHostelBlock] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const insets = useSafeAreaInsets();
  const [avatarUri, setAvatarUri] = useState<string | undefined>(undefined);

  useEffect(() => {
    StorageService.getProfile().then((p) => {
      setProfile(p);
      setName(p.name);
      setUsn(p.usn);
      setBranch(p.branch);
      setMail(p.mail);
      setContactNumber(p.contactNumber);
      setGuardianContact(p.guardianContact);
      setHostelBlock(p.hostelBlock);
      setRoomNumber(p.roomNumber);
      setAvatarUri(p.avatarUri);
    });
  }, []);

  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  // Account security modals (Change Password / Sign Out)
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  const applyNewAvatar = async (newUri: string | undefined) => {
    try {
      setIsUploadingPhoto(true);
      setAvatarUri(newUri);
      if (profile) {
        const updated = { ...profile, avatarUri: newUri };
        setProfile(updated);
        await StorageService.updateProfile(updated);
      }
      if (newUri) {
        Alert.alert('Photo Updated', 'Your profile photo has been updated.');
      } else {
        Alert.alert('Photo Removed', 'Your profile photo has been removed.');
      }
    } catch (err) {
      console.warn('Error saving photo', err);
      Alert.alert('Error', 'Could not save photo. Please try again.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handlePickFromWeb = () => {
    if (typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e: any) => {
      const file = e.target?.files?.[0];
      if (file) {
        setIsUploadingPhoto(true);
        const reader = new FileReader();
        reader.onload = (uploadEvent) => {
          const dataUrl = uploadEvent.target?.result as string;
          if (dataUrl) {
            applyNewAvatar(dataUrl);
          } else {
            setIsUploadingPhoto(false);
          }
        };
        reader.onerror = () => {
          setIsUploadingPhoto(false);
          Alert.alert('Error', 'Could not read image file.');
        };
        reader.readAsDataURL(file);
      }
    };
    input.click();
  };

  // Simple & direct gallery picker
  const pickFromGallery = async () => {
    if (Platform.OS === 'web') {
      handlePickFromWeb();
      return;
    }

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (permission.granted === false) {
        Alert.alert(
          'Permission Needed',
          'Please allow photo library access to choose a profile photo.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const newUri = asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
        await applyNewAvatar(newUri);
      }
    } catch (err) {
      console.warn('Gallery pick error', err);
      Alert.alert('Error', 'Could not open photo gallery.');
    }
  };

  const handleRemovePhoto = async () => {
    await applyNewAvatar(undefined);
  };

  const handleSaveProfile = async () => {
    if (!name.trim() || !usn.trim()) {
      Alert.alert('Required Fields', 'Name and USN cannot be empty.');
      return;
    }

    if (!profile) return;

    const updatedProfile: UserProfile = {
      ...profile,
      name: name.trim(),
      usn: usn.trim().toUpperCase(),
      branch: branch.trim(),
      mail: mail.trim(),
      contactNumber: contactNumber.trim(),
      guardianContact: guardianContact.trim(),
      hostelBlock: hostelBlock.trim(),
      roomNumber: roomNumber.trim(),
      avatarUri,
    };

    await StorageService.updateProfile(updatedProfile);
    setProfile(updatedProfile);
    Alert.alert('Profile Saved', 'Your 4-year student record has been updated.');
  };

  // Single Device Policy Handlers
  const handleVerifyDevice = () => {
    Alert.alert(
      '✅ Authorized Primary Device',
      `Device Model: ${profile?.deviceModel || 'Not yet bound'}\nHardware ID: ${profile?.activeDeviceId || 'Unbound'}\nBinding Status: ${profile?.activeDeviceId ? 'Active & Bound' : 'Unbound'}\n\nSingle Device Policy is ACTIVE. This device is the only hardware authorized to access your student account.`
    );
  };

  const handleRequestDeviceReset = async () => {
    const res = await api.requestDeviceReset({
      reason: 'Student requested new hardware re-binding from profile',
    });
    if (res.ok && res.data?.message) {
      Alert.alert('Request Submitted to Admin', res.data.message);
    } else {
      Alert.alert('Request Failed', res.error || 'Unable to reach server. Please try again when online.');
    }
  };

  const handleChangePasswordSubmit = async () => {
    setPasswordError('');
    if (!currentPassword || !newPassword) {
      setPasswordError('Please fill in your current and new passwords.');
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError('New password must be at least 8 characters and contain both letters and numbers.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      const res = await api.studentChangePassword(currentPassword, newPassword);
      if (!res.ok) {
        setPasswordError(res.error || 'Could not update password.');
        return;
      }
      setShowChangePasswordModal(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      Alert.alert('Password Updated', 'Your account password has been changed securely.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out of your student account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await api.studentLogout();
          SecureSessionService.notifyStudentUnauthorized();
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      {/* Top Back Navigation Bar */}
      <View style={styles.profileTopBar}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('HomeTab'))}
          activeOpacity={0.75}
          hitSlop={ICON_HIT_SLOP}
        >
          <Text style={styles.backButtonText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.profileTitleHeader} numberOfLines={1}>Student Profile</Text>
        <View style={{ width: 68 }} />
      </View>

      <KeyboardAvoidingView behavior={KBV_BEHAVIOR} style={{ flex: 1 }}>
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 24, 40) },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
        {/* Avatar Card */}
        <View style={styles.avatarCard}>
          <TouchableOpacity
            style={styles.avatarWrapper}
            onPress={pickFromGallery}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Change profile photo"
          >
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatarImg} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarInitial}>{name.charAt(0) || 'S'}</Text>
              </View>
            )}
            <View style={styles.cameraIconBtn}>
              <Camera size={14} color="#FFFFFF" />
            </View>
          </TouchableOpacity>

          <View style={styles.avatarActionsRow}>
            <TouchableOpacity
              style={styles.changePhotoBtn}
              onPress={pickFromGallery}
              activeOpacity={0.8}
            >
              {isUploadingPhoto ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Camera size={13} color={colors.primary} />
              )}
              <Text style={styles.changePhotoBtnText}>
                {isUploadingPhoto ? 'Uploading...' : 'Change Photo'}
              </Text>
            </TouchableOpacity>

            {avatarUri ? (
              <TouchableOpacity
                style={styles.removePhotoSmallBtn}
                onPress={handleRemovePhoto}
                activeOpacity={0.8}
              >
                <Trash2 size={12} color="#DC2626" />
                <Text style={styles.removePhotoSmallText}>Remove</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <Text style={styles.profileName}>{name || 'Student Name'}</Text>
          <Text style={styles.profileBranch}>{branch || 'Department'}</Text>

          {/* Privacy Badge */}
          <View style={styles.privacyShield}>
            <Lock size={12} color="#0D9488" />
            <Text style={styles.privacyShieldText}>
              Public Identity: <Text style={{ fontWeight: '800' }}>USN Only ({usn})</Text>
            </Text>
          </View>
          <Text style={styles.privacyExplainer}>
            In all public outpass rosters and leave records, only your USN is displayed. Your name,
            email, and phone are protected.
          </Text>
        </View>

        {/* =======================================================
            PROFILE FIELDS
           ======================================================= */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeading}>ACADEMIC & HOSTEL CREDENTIALS</Text>

          {/* USN */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>University Seat Number (USN) *</Text>
            <View style={styles.inputContainer}>
              <Shield size={16} color={colors.primary} />
              <TextInput
                style={styles.inputField}
                value={usn}
                onChangeText={setUsn}
                placeholder="e.g., 1RV22CS089"
                autoCapitalize="characters"
              />
            </View>
          </View>

          {/* Full Name */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Student Full Name *</Text>
            <View style={styles.inputContainer}>
              <User size={16} color={colors.textSecondary} />
              <TextInput
                style={styles.inputField}
                value={name}
                onChangeText={setName}
                placeholder="Full Name"
              />
            </View>
          </View>

          {/* Branch */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Branch / Department *</Text>
            <View style={styles.inputContainer}>
              <BookOpen size={16} color={colors.textSecondary} />
              <TextInput
                style={styles.inputField}
                value={branch}
                onChangeText={setBranch}
                placeholder="e.g. Computer Science & Engineering"
              />
            </View>
          </View>

          {/* College Email */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>College Email ID *</Text>
            <View style={styles.inputContainer}>
              <Mail size={16} color={colors.textSecondary} />
              <TextInput
                style={styles.inputField}
                value={mail}
                onChangeText={setMail}
                placeholder="student@college.edu.in"
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </View>
          </View>

          {/* Contact Number */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Student Contact Number *</Text>
            <View style={styles.inputContainer}>
              <Phone size={16} color={colors.textSecondary} />
              <TextInput
                style={styles.inputField}
                value={contactNumber}
                onChangeText={setContactNumber}
                placeholder="+91 98765 43210"
                keyboardType="phone-pad"
              />
            </View>
          </View>

          {/* Guardian Contact */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Parent / Guardian Emergency Contact *</Text>
            <View style={styles.inputContainer}>
              <Phone size={16} color={colors.danger} />
              <TextInput
                style={styles.inputField}
                value={guardianContact}
                onChangeText={setGuardianContact}
                placeholder="+91 98765 01234"
                keyboardType="phone-pad"
              />
            </View>
          </View>

          {/* Hostel Block & Room */}
          <View style={styles.rowTwo}>
            <View style={{ flex: 1.5, minWidth: 165 }}>
              <Text style={styles.fieldLabel}>Hostel Block</Text>
              <View style={styles.inputContainer}>
                <Home size={16} color={colors.textSecondary} />
                <TextInput
                  style={styles.inputField}
                  value={hostelBlock}
                  onChangeText={setHostelBlock}
                  placeholder="e.g., Cauvery Block B-3"
                />
              </View>
            </View>

            <View style={{ flex: 1, minWidth: 90 }}>
              <Text style={styles.fieldLabel}>Room No.</Text>
              <View style={styles.inputContainer}>
                <TextInput
                  style={[styles.inputField, { textAlign: 'center', fontWeight: '700' }]}
                  value={roomNumber}
                  onChangeText={setRoomNumber}
                  placeholder="B-304"
                />
              </View>
            </View>
          </View>

          {/* Save Button */}
          <TouchableOpacity
            style={styles.saveBtn}
            onPress={handleSaveProfile}
            activeOpacity={0.85}
          >
            <Save size={18} color="#FFFFFF" />
            <Text style={styles.saveBtnText}>Save Profile Changes</Text>
          </TouchableOpacity>
        </View>

        {/* Single Device Policy Card */}
        <View style={styles.deviceSecurityCard}>
          <View style={styles.deviceSecurityHeader}>
            <View style={styles.deviceSecurityIconBadge}>
              <Smartphone size={18} color="#0D9488" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.deviceSecurityTitle}>Single-Device Login Policy Active</Text>
              <Text style={styles.deviceSecuritySubHead}>
                Handled & Enforced by Hostel Admin Desk
              </Text>
            </View>
            <View style={styles.boundBadge}>
              <Text style={styles.boundBadgeText}>1 Device Locked</Text>
            </View>
          </View>

          {/* Bound Specs Box */}
          <View style={styles.deviceSpecsBox}>
            <View style={styles.specRow}>
              <Text style={styles.specLabel}>Authorized Hardware:</Text>
              <Text style={styles.specVal}>{profile?.deviceModel || 'Not bound yet'}</Text>
            </View>
            <View style={styles.specRow}>
              <Text style={styles.specLabel}>Hardware ID:</Text>
              <Text style={styles.specValMono}>{profile?.activeDeviceId || 'Unbound'}</Text>
            </View>
            <View style={styles.specRow}>
              <Text style={styles.specLabel}>Allowed Logins:</Text>
              <Text style={[styles.specVal, { color: '#0F766E', fontWeight: '800' }]}>
                Strictly 1 Device (Multi-login blocked)
              </Text>
            </View>
          </View>

          <Text style={styles.deviceSecurityText}>
            Under AIETNEST hostel regulations, students cannot log in on multiple devices.
            Simultaneous logins from laptops, tablets, or secondary phones are blocked at the server level.
            All hardware authorizations and resets are handled by the Hostel Admin.
          </Text>

          {/* Action Buttons */}
          <View style={styles.deviceActionsCol}>
            <TouchableOpacity
              style={styles.verifyDeviceBtn}
              onPress={handleVerifyDevice}
              activeOpacity={0.8}
            >
              <Shield size={14} color="#0D9488" />
              <Text style={styles.verifyDeviceBtnText}>Verify Authorized Primary Device</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.requestResetBtn}
              onPress={handleRequestDeviceReset}
              activeOpacity={0.8}
            >
              <RefreshCw size={13} color={colors.primary} />
              <Text style={styles.requestResetBtnText}>
                Request Device Re-Binding (Admin Handled)
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 4-Year Persistence Guarantee Card */}
        <View style={styles.guaranteeCard}>
          <CheckCircle2 size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.guaranteeTitle}>4-Year Data Persistence</Text>
            <Text style={styles.guaranteeDesc}>
              Once registered, your profile, IA marks, attendance history, and semester grade sheets
              are maintained securely in local storage for your entire 4-year engineering tenure.
            </Text>
          </View>
        </View>

        {/* Student Document Vault Shortcut */}
        <View style={styles.shortcutsContainer}>
          <TouchableOpacity
            style={styles.portalShortcutBtn}
            onPress={() => navigation.navigate('Documents')}
            activeOpacity={0.85}
          >
            <View style={styles.portalShortcutLeft}>
              <View style={[styles.portalShortcutIcon, { backgroundColor: colors.primarySubtle }]}>
                <FileText size={18} color={colors.primaryDark} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.portalShortcutTitle}>Student Document Vault</Text>
                <Text style={styles.portalShortcutSub}>Official marks cards, RVCE student ID, and hostel room allotment</Text>
              </View>
            </View>
            <ChevronRight size={16} color={colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.portalShortcutBtn, { marginTop: 10 }]}
            onPress={() => navigation.navigate('AdminPortal')}
            activeOpacity={0.85}
          >
            <View style={styles.portalShortcutLeft}>
              <View style={[styles.portalShortcutIcon, { backgroundColor: '#EEF2FF' }]}>
                <Shield size={18} color="#4F46E5" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.portalShortcutTitle}>Staff & Guard Desks Portal</Text>
                <Text style={styles.portalShortcutSub}>Guard, Warden, SWO, HOD & AO dashboards for gate checks, leave approvals, and operations</Text>
              </View>
            </View>
            <ChevronRight size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* Account Security & Lifecycle (Play Store compliant) */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionHeading}>ACCOUNT & SECURITY</Text>

          <TouchableOpacity
            style={styles.accountActionBtn}
            onPress={() => {
              setPasswordError('');
              setShowChangePasswordModal(true);
            }}
            activeOpacity={0.82}
          >
            <Key size={16} color={colors.primary} />
            <Text style={styles.accountActionBtnText}>Change Account Password</Text>
            <ChevronRight size={15} color={colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.accountActionBtn, { marginBottom: 0 }]}
            onPress={handleSignOut}
            activeOpacity={0.82}
          >
            <LogOut size={16} color="#D97706" />
            <Text style={[styles.accountActionBtnText, { color: '#B45309' }]}>Sign Out</Text>
            <ChevronRight size={15} color={colors.textSecondary} />
          </TouchableOpacity>

          <View style={{ marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: '#F1F5F9', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Lock size={14} color={colors.textSecondary} />
            <Text style={{ flex: 1, fontSize: 11, color: colors.textSecondary, lineHeight: 16 }}>
              Student accounts cannot be self-deleted. Contact the Administrative Officer (AO) desk to request account removal.
            </Text>
          </View>
        </View>

        {/* Footer Brand */}
        <View style={styles.footerBrand}>
          <Text style={styles.footerName}>AIETNEST</Text>
          <Text style={styles.footerTagline}>A connected home for every AIET hosteller</Text>
          <Text style={styles.footerVersion}>Version 1.0.0 • Hostel Resident Portal</Text>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Change Password Modal */}
      <Modal
        visible={showChangePasswordModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowChangePasswordModal(false)}
      >
        <KeyboardAvoidingView behavior={KBV_BEHAVIOR} style={styles.secModalOverlay}>
          <View style={styles.secModalCard}>
            <View style={styles.secModalHeader}>
              <Text style={styles.secModalTitle}>Change Password</Text>
              <TouchableOpacity onPress={() => setShowChangePasswordModal(false)} hitSlop={ICON_HIT_SLOP}>
                <X size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.fieldLabel}>Current Password</Text>
            <View style={[styles.inputContainer, { marginBottom: 10 }]}>
              <Key size={15} color={colors.textSecondary} />
              <TextInput
                style={styles.inputField}
                value={currentPassword}
                onChangeText={setCurrentPassword}
                secureTextEntry
                autoCapitalize="none"
                placeholder="Enter current password"
              />
            </View>
            <Text style={styles.fieldLabel}>New Password</Text>
            <View style={[styles.inputContainer, { marginBottom: 10 }]}>
              <Key size={15} color={colors.textSecondary} />
              <TextInput
                style={styles.inputField}
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
                autoCapitalize="none"
                placeholder="Min 8 chars, letter + number"
              />
            </View>
            <Text style={styles.fieldLabel}>Confirm New Password</Text>
            <View style={[styles.inputContainer, { marginBottom: 10 }]}>
              <Key size={15} color={colors.textSecondary} />
              <TextInput
                style={styles.inputField}
                value={confirmNewPassword}
                onChangeText={setConfirmNewPassword}
                secureTextEntry
                autoCapitalize="none"
                placeholder="Re-enter new password"
              />
            </View>
            {!!passwordError && <Text style={styles.secModalError}>{passwordError}</Text>}
            <TouchableOpacity
              style={[styles.saveBtn, passwordBusy && { opacity: 0.7 }]}
              onPress={handleChangePasswordSubmit}
              disabled={passwordBusy}
            >
              {passwordBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveBtnText}>Update Password</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    ...Platform.select({
      web: {
        maxWidth: 960,
        width: '100%',
        alignSelf: 'center',
        paddingHorizontal: 28,
        paddingTop: 20,
      },
    }),
  },
  avatarCard: {
    backgroundColor: colors.surfaceCard,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  avatarWrapper: {
    position: 'relative',
    marginBottom: 12,
  },
  avatarImg: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 3,
    borderColor: colors.primary,
  },
  avatarPlaceholder: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 32,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  cameraIconBtn: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: colors.primary,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  changePhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryLight + '15',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    marginTop: 8,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: colors.primary + '30',
  },
  changePhotoBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  profileName: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  profileBranch: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    marginBottom: 8,
  },
  privacyShield: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#99F6E4',
    marginTop: 4,
  },
  privacyShieldText: {
    fontSize: 11,
    color: '#0F766E',
    fontWeight: '600',
  },
  privacyExplainer: {
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 8,
    paddingHorizontal: 10,
    lineHeight: 15,
  },
  sectionCard: {
    backgroundColor: colors.surfaceCard,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  sectionHeading: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 14,
  },
  fieldGroup: {
    marginBottom: 12,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 6,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
  },
  inputField: {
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
    marginBottom: 14,
  },
  saveBtn: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    marginTop: 8,
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  guaranteeCard: {
    backgroundColor: colors.primarySubtle,
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    marginBottom: 20,
  },
  guaranteeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  guaranteeDesc: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 15,
  },
  footerBrand: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  footerName: {
    fontSize: 16,
    fontWeight: '900',
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  footerTagline: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
    marginTop: 2,
  },
  footerVersion: {
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 4,
  },
  shortcutsContainer: {
    gap: 10,
    marginBottom: 16,
  },
  portalShortcutBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  portalShortcutLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  portalShortcutIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  portalShortcutTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.text,
  },
  portalShortcutSub: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2,
  },
  profileTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surfaceCard,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    width: 68,
    minHeight: 34,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  profileTitleHeader: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
    textAlign: 'center',
    flex: 1,
  },
  deviceSecurityCard: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  deviceSecurityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 10,
  },
  deviceSecurityIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#CCFBF1',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  deviceSecurityTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F766E',
  },
  deviceSecuritySubHead: {
    fontSize: 10,
    color: '#115E59',
    marginTop: 1,
  },
  boundBadge: {
    backgroundColor: '#0D9488',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    flexShrink: 0,
  },
  boundBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FFFFFF',
    textTransform: 'uppercase',
  },
  deviceSpecsBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#CCFBF1',
    marginBottom: 10,
    gap: 4,
  },
  specRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  specLabel: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  specVal: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
    flexShrink: 1,
    textAlign: 'right',
  },
  specValMono: {
    fontSize: 10,
    fontWeight: '700',
    fontFamily: MONO_FONT,
    color: colors.primary,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    flexShrink: 1,
  },
  deviceSecurityText: {
    fontSize: 11,
    color: '#115E59',
    lineHeight: 16,
    marginBottom: 12,
  },
  deviceActionsCol: {
    gap: 8,
  },
  verifyDeviceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingVertical: 9,
    borderRadius: 8,
  },
  verifyDeviceBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F766E',
  },
  simulateBlockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingVertical: 9,
    borderRadius: 8,
  },
  simulateBlockBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
  },
  requestResetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 8,
    borderRadius: 8,
  },
  requestResetBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  avatarActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    marginBottom: 6,
  },
  removePhotoSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  removePhotoSmallText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  accountActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
  },
  accountDeleteBtn: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    marginBottom: 0,
  },
  accountActionBtnText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  secModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  secModalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
  },
  secModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  secModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  secModalWarnText: {
    fontSize: 12,
    color: '#7F1D1D',
    backgroundColor: '#FEF2F2',
    borderRadius: 8,
    padding: 10,
    lineHeight: 17,
    marginBottom: 12,
  },
  secModalError: {
    fontSize: 12,
    fontWeight: '600',
    color: '#DC2626',
    marginBottom: 8,
  },
});
