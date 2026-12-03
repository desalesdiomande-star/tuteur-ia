ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS voice_transcription_consent boolean NOT NULL DEFAULT false;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
