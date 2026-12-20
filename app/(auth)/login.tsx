import { AlertCircle, LogIn } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton, HairlineCard, StatusBanner } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  MIN_TOUCH_TARGET,
  radii,
  SCREEN_MARGIN,
  spacing,
} from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';
import { typography } from '@/theme/typography';

export default function LoginScreen() {
  const { tokens } = useTheme();
  const { signIn, isConfigured, isSyncing } = useAuth();
  const insets = useSafeAreaInsets();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isBusy = submitting || isSyncing;

  const handleSubmit = async () => {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const result = await signIn(email, password);
      if (!result.ok) {
        setErrorMessage(
          result.error ?? 'Anmeldung fehlgeschlagen. Bitte versuche es erneut.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.flex, { backgroundColor: tokens.canvas }]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + spacing.xl,
            paddingBottom: insets.bottom + spacing.lg,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={[styles.brand, { color: tokens.inkBlack }]}>
              Fitpingi
            </Text>
            <Text style={[styles.subtitle, { color: tokens.inkSecondary }]}>
              Melde dich einmal online mit deinem bestehenden Konto an. Danach
              funktioniert die App dauerhaft offline.
            </Text>
          </View>

          {!isConfigured ? (
            <StatusBanner
              variant="warning"
              label="Supabase nicht konfiguriert"
              description="Hinterlege EXPO_PUBLIC_SUPABASE_URL und EXPO_PUBLIC_SUPABASE_ANON_KEY in deiner lokalen .env-Datei, um dich anzumelden."
            />
          ) : null}

          {errorMessage ? (
            <StatusBanner
              variant="error"
              icon={AlertCircle}
              label="Anmeldung nicht möglich"
              description={errorMessage}
            />
          ) : null}

          <HairlineCard>
            <View style={styles.form}>
              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: tokens.ink }]}>E-Mail</Text>
                <TextInput
                  value={email}
                  onChangeText={(next) => {
                    setEmail(next);
                    if (errorMessage) {
                      setErrorMessage(null);
                    }
                  }}
                  onFocus={() => setFocusedField('email')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="name@beispiel.de"
                  placeholderTextColor={tokens.inkMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  editable={!isBusy}
                  accessibilityLabel="E-Mail-Adresse"
                  style={[
                    styles.input,
                    {
                      backgroundColor: tokens.inset,
                      color: tokens.ink,
                      borderColor:
                        focusedField === 'email'
                          ? tokens.accent.accentBorder
                          : tokens.inputBorder,
                      borderWidth: focusedField === 'email' ? 1.5 : 1,
                    },
                  ]}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: tokens.ink }]}>
                  Passwort
                </Text>
                <TextInput
                  value={password}
                  onChangeText={(next) => {
                    setPassword(next);
                    if (errorMessage) {
                      setErrorMessage(null);
                    }
                  }}
                  onFocus={() => setFocusedField('password')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="Passwort eingeben"
                  placeholderTextColor={tokens.inkMuted}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="password"
                  textContentType="password"
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    void handleSubmit();
                  }}
                  editable={!isBusy}
                  accessibilityLabel="Passwort"
                  style={[
                    styles.input,
                    {
                      backgroundColor: tokens.inset,
                      color: tokens.ink,
                      borderColor:
                        focusedField === 'password'
                          ? tokens.accent.accentBorder
                          : tokens.inputBorder,
                      borderWidth: focusedField === 'password' ? 1.5 : 1,
                    },
                  ]}
                />
              </View>

              <ActionButton
                variant="primary"
                icon={LogIn}
                label={
                  isSyncing
                    ? 'Synchronisiere Daten…'
                    : submitting
                      ? 'Wird angemeldet…'
                      : 'Anmelden'
                }
                loading={isBusy}
                disabled={isBusy}
                onPress={() => {
                  void handleSubmit();
                }}
              />
            </View>
          </HairlineCard>

          <Text style={[styles.footnote, { color: tokens.inkMuted }]}>
            Privat-App ohne Selbstregistrierung. Konten werden direkt im
            Supabase-Projekt angelegt.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: SCREEN_MARGIN,
  },
  container: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    gap: spacing.md,
  },
  header: {
    gap: spacing.xs,
  },
  brand: {
    ...typography.displayHero,
  },
  subtitle: {
    ...typography.bodySm,
  },
  form: {
    gap: spacing.md,
  },
  fieldGroup: {
    gap: spacing.xxs,
  },
  label: {
    ...typography.label,
  },
  input: {
    ...typography.body,
    minHeight: MIN_TOUCH_TARGET + 4,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  footnote: {
    ...typography.caption,
  },
});
