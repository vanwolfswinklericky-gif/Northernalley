import { usePrivy } from '@privy-io/expo';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { apiRequest } from '@/lib/api';
import { useReviewerAuthStore } from '@/store/reviewerAuthStore';

const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://northernalley.vercel.app';

const profileResponseSchema = z.object({
  user: z.object({
    name: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
  }).optional(),
  error: z.string().optional(),
});

const messageResponseSchema = z.object({
  error: z.string().optional(),
});

export function useProfile() {
  const { user } = usePrivy();
  const queryClient = useQueryClient();
  const reviewerSession = useReviewerAuthStore((state) => state.session);
  const userId = reviewerSession?.userId ?? user?.id;

  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    enabled: !!userId,
    queryFn: async () => {
      const response = await apiRequest(`${API_URL}/api/me?privyUserId=${encodeURIComponent(userId!)}`);
      const parsed = profileResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error('The server returned an invalid profile response.');
      if (!response.ok || !parsed.data.user) {
        throw new Error(parsed.data.error || `Profile request failed (HTTP ${response.status}).`);
      }
      return parsed.data.user;
    },
    staleTime: 60_000,
  });

  const saveProfile = useMutation({
    mutationFn: async (profile: { name: string; email: string; avatarUrl: string | null }) => {
      const response = await apiRequest(`${API_URL}/api/user`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ privyUserId: userId, ...profile }),
      });
      const parsed = messageResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error('The server returned an invalid save response.');
      if (!response.ok) {
        throw new Error(parsed.data.error || `Profile save failed (HTTP ${response.status}).`);
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['profile', userId] }),
  });

  const deleteProfile = useMutation({
    mutationFn: async () => {
      const response = await apiRequest(`${API_URL}/api/delete-user`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ privyUserId: userId }),
      });
      const parsed = messageResponseSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error('The server returned an invalid delete response.');
      if (!response.ok) {
        throw new Error(parsed.data.error || `Account deletion failed (HTTP ${response.status}).`);
      }
    },
    onSuccess: () => queryClient.removeQueries({ queryKey: ['profile', userId] }),
  });

  return {
    profileQuery,
    saveProfile,
    deleteProfile,
    isReviewer: !!reviewerSession,
  };
}
