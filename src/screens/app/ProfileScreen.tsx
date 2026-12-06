// src/screens/app/ProfileScreen.tsx

import { Button } from '@/components/ui/Button';
import { Container } from '@/components/ui/Container';
import { Screen } from '@/components/ui/Screen';
import { TextInput } from '@/components/ui/TextInput';
import { COLORS, RADIUS, SPACING } from '@/constants/theme';
import { useProfile } from '@/hooks/useProfile';
import { sanitizeDisplayName } from '@/utils/displayName';
import { Ionicons } from '@expo/vector-icons';
import { usePrivy } from '@privy-io/expo';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';

interface ProfileScreenProps {
  onBack: () => void;
  onSignOut: () => void;
}

export function ProfileScreen({ onBack, onSignOut }: ProfileScreenProps) {
  const { user, logout, getAccessToken } = usePrivy();
  const [nameOverride, setName] = useState<string | null>(null);
  const [emailOverride, setEmail] = useState<string | null>(null);
  const [avatarOverride, setAvatarUrl] = useState<string | null | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const {
    profileQuery,
    saveProfile,
    accountClosureQuery,
    deleteProfile,
    isReviewer,
  } = useProfile();

  const name = nameOverride ?? sanitizeDisplayName(profileQuery.data?.name ?? '');
  const email = emailOverride ?? profileQuery.data?.email ?? '';
  const avatarUrl = avatarOverride === undefined
    ? profileQuery.data?.avatarUrl ?? null
    : avatarOverride;

  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
      });
      if (!result.canceled) {
        await uploadImage(result.assets[0]);
      }
    } catch (error) {
      console.error('Unable to select profile image:', error);
      Alert.alert(
        'Image selection failed',
        error instanceof Error ? error.message : 'Please try selecting the image again.',
      );
    }
  };

  const uploadImage = async (asset: ImagePicker.ImagePickerAsset) => {
    setUploading(true);
    try {
      const accessToken = await getAccessToken();
      if (!accessToken) {
        throw new Error('Please sign in again before uploading a profile image.');
      }

      const file = new File(asset.uri);
      const res = await expoFetch(`${API_URL}/api/upload-avatar`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': file.type || asset.mimeType || 'image/jpeg',
        },
        body: file,
      });
      const data: { url?: string; error?: string } = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Image upload failed (HTTP ${res.status}).`);
      }
      if (!data.url) {
        throw new Error('The server did not return an image URL.');
      }
      setAvatarUrl(data.url);
    } catch (error) {
      console.error('Unable to upload profile image:', error);
      Alert.alert(
        'Image upload failed',
        error instanceof Error ? error.message : 'Please try uploading the image again.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    if (!user?.id) return;
    try {
      await saveProfile.mutateAsync({
        email,
        name: sanitizeDisplayName(name),
        avatarUrl,
      });
      Alert.alert('Success', 'Profile updated successfully.');
      onBack();
    } catch (error) {
      Alert.alert(
        'Error',
        error instanceof Error ? error.message : 'Failed to update profile.',
      );
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account',
      'Before closing your account, transfer all Base ETH and ERC-20 tokens out of your wallet. This check does not cover NFTs or assets on other networks. Account deletion is permanent.',
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Delete', 
          style: 'destructive',
          onPress: async () => {
            if (!user?.id) return;
            try {
              await deleteProfile.mutateAsync();
              await logout();
              onSignOut();
            } catch (error) {
              Alert.alert(
                'Error',
                error instanceof Error ? error.message : 'Failed to delete account.',
              );
            }
          } 
        },
      ]
    );
  };

  return (
    <Screen
      onBack={onBack}
      title="Profile"
      footer={
        <View style={{ paddingBottom: 24 }}>
          <Button
            label="Save Changes"
            loading={saveProfile.isPending}
            disabled={isReviewer}
            onPress={handleSave}
            variant="accent"
            testID="profile-save"
          />
        </View>
      }
    >
      {profileQuery.isLoading && (
        <ActivityIndicator
          color={COLORS.accent}
          accessibilityLabel="Loading profile"
          testID="profile-loading"
        />
      )}
      {profileQuery.isError && (
        <Text style={styles.loadError} accessibilityRole="alert">
          {profileQuery.error instanceof Error
            ? profileQuery.error.message
            : 'Could not load profile details.'}
        </Text>
      )}

      {/* Avatar Section */}
      <View style={styles.avatarWrap}>
        <Pressable
          onPress={pickImage}
          style={styles.avatar}
          disabled={uploading || isReviewer}
          testID="profile-pick-avatar"
          accessibilityRole="button"
          accessibilityLabel="Change profile photo"
        >
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatarImage} />
          ) : (
            <Text style={styles.avatarText}>
              {name ? sanitizeDisplayName(name).substring(0, 2).toUpperCase() : 'U'}
            </Text>
          )}
          
          {/* Camera Button */}
          <View style={styles.camera}>
            {uploading ? (
              <ActivityIndicator size="small" color={COLORS.accent} />
            ) : (
              <Ionicons name="camera" size={18} color="#fff" />
            )}
          </View>
        </Pressable>
        <Text style={styles.changePhotoText} numberOfLines={1}>Tap to change photo</Text>
      </View>

      {/* Input Form */}
      <Container style={styles.formCard}>
        <TextInput 
          label="Full Name" 
          value={name} 
          onChange={setName} 
          placeholder="John Doe" 
          autoCapitalize="words" 
          maxLength={200}
          testID="profile-name"
        />
        <TextInput 
          label="Email Address" 
          value={email} 
          onChange={setEmail} 
          placeholder="you@example.com" 
          keyboardType="email-address" 
          autoCapitalize="none" 
          editable={false}
        />
      </Container>

      {/* Danger Zone */}
      <Container style={styles.dangerZone}>
        <View style={styles.dangerHeader}>
          <Ionicons name="warning" size={20} color={COLORS.danger} />
          <Text style={styles.dangerTitle}>Danger Zone</Text>
        </View>
        <Text style={styles.dangerText}>
          Before deleting, transfer all Base ETH and ERC-20 tokens out of your wallet. This check does not cover NFTs or assets on other networks.
        </Text>
        {!isReviewer && accountClosureQuery.isLoading && (
          <View style={styles.closureStatus}>
            <ActivityIndicator
              color={COLORS.accent}
              accessibilityLabel="Checking wallet balance"
              testID="account-closure-check-loading"
            />
            <Text style={styles.closureStatusText}>Checking your Base wallet...</Text>
          </View>
        )}
        {!isReviewer && accountClosureQuery.isError && (
          <View style={styles.closureStatus}>
            <Text style={styles.closureError} accessibilityRole="alert">
              {accountClosureQuery.error instanceof Error
                ? accountClosureQuery.error.message
                : 'Could not verify your wallet balance.'}
            </Text>
            <Pressable
              onPress={() => accountClosureQuery.refetch()}
              accessibilityRole="button"
              accessibilityLabel="Check wallet balance again"
              testID="account-closure-check-retry"
            >
              <Text style={styles.closureRetry}>Check again</Text>
            </Pressable>
          </View>
        )}
        {!isReviewer && accountClosureQuery.data && !accountClosureQuery.data.canClose && (
          <Text style={styles.closureError} accessibilityRole="alert">
            Your Base wallet still has funds. Transfer all ETH and ERC-20 tokens out before deleting your account.
          </Text>
        )}
        <Button 
          label="Delete Account" 
          variant="danger" 
          loading={deleteProfile.isPending} 
          disabled={
            isReviewer ||
            accountClosureQuery.isLoading ||
            accountClosureQuery.isError ||
            accountClosureQuery.data?.canClose !== true
          }
          onPress={handleDeleteAccount} 
          testID="profile-delete-account"
        />
      </Container>
    </Screen>
  );
}

const styles = StyleSheet.create({
  loadError: {
    color: COLORS.danger,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: SPACING.s3,
  },
  avatarWrap: { 
    alignItems: 'center', 
    marginBottom: SPACING.s5,
    marginTop: 10,
  },
  avatar: { 
    width: 104, 
    height: 104, 
    borderRadius: 52, 
    backgroundColor: COLORS.accentSoft, 
    alignItems: 'center', 
    justifyContent: 'center', 
    overflow: 'visible', 
    borderWidth: 2, 
    borderColor: COLORS.accentMedium,
    marginBottom: 8,
  },
  avatarImage: { 
    width: 100, 
    height: 100, 
    borderRadius: 50 
  },
  avatarText: { 
    color: COLORS.accent, 
    fontSize: 36, 
    fontWeight: '700' 
  },
  camera: { 
    position: 'absolute', 
    right: 0, 
    bottom: 0, 
    width: 36, 
    height: 36, 
    borderRadius: 18, 
    backgroundColor: COLORS.accent, 
    alignItems: 'center', 
    justifyContent: 'center', 
    borderWidth: 3, 
    borderColor: COLORS.bg 
  },
  changePhotoText: {
    fontSize: 13,
    color: COLORS.accent,
    fontWeight: '600',
  },
  formCard: {
    padding: 20,
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.card,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 12,
    elevation: 2,
    marginBottom: 20,
  },
  dangerZone: { 
    padding: 20, 
    backgroundColor: COLORS.downSoft, 
    borderRadius: RADIUS.xl, 
    borderWidth: 1, 
    borderColor: '#FCA5A5',
    marginBottom: 20,
  },
  dangerHeader: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: 8, 
    marginBottom: 8 
  },
  dangerTitle: { 
    color: COLORS.danger, 
    fontSize: 16, 
    fontWeight: '700' 
  },
  dangerText: { 
    color: COLORS.danger, 
    fontSize: 13, 
    marginBottom: 16, 
    lineHeight: 18, 
    opacity: 0.8 
  },
  closureStatus: {
    alignItems: 'flex-start',
    gap: SPACING.s2,
    marginBottom: SPACING.s3,
  },
  closureStatusText: {
    color: COLORS.t2,
    fontSize: 13,
    lineHeight: 18,
  },
  closureError: {
    color: COLORS.danger,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: SPACING.s3,
  },
  closureRetry: {
    color: COLORS.accent,
    fontSize: 14,
    fontWeight: '600',
  },
});