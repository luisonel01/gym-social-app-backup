-- GYM SOCIAL: aprobación centralizada de gimnasios.
-- No elimina ni modifica gimnasios, membresías ni usuarios existentes.

-- La lista de administradores generales se mantiene privada.
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_admins FROM PUBLIC, anon, authenticated;

-- Mantener la comprobación de administrador general en el servidor.
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

-- Asegurar que la cuenta designada sea el único administrador general inicial.
INSERT INTO public.platform_admins (user_id)
VALUES ('8c67e627-f253-4ee9-b5fa-e68c21f478f8')
ON CONFLICT (user_id) DO NOTHING;

-- Solicitudes separadas de los gimnasios publicados.
CREATE TABLE IF NOT EXISTS public.gym_creation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  gym_name text NOT NULL CHECK (char_length(trim(gym_name)) BETWEEN 2 AND 100),
  gym_address text NOT NULL CHECK (char_length(trim(gym_address)) BETWEEN 5 AND 250),
  contact_phone text NOT NULL CHECK (char_length(trim(contact_phone)) BETWEEN 7 AND 25),
  responsible_name text NOT NULL CHECK (char_length(trim(responsible_name)) BETWEEN 2 AND 100),
  website_or_social text CHECK (website_or_social IS NULL OR char_length(trim(website_or_social)) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  gym_id uuid REFERENCES public.gyms(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gym_creation_requests_review_consistency CHECK (
    (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND gym_id IS NULL)
    OR
    (status = 'approved' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
    OR
    (status = 'rejected' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND gym_id IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS gym_creation_requests_one_pending_per_user_idx
  ON public.gym_creation_requests(requester_id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS gym_creation_requests_status_created_idx
  ON public.gym_creation_requests(status, created_at DESC);

ALTER TABLE public.gym_creation_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS gym_creation_requests_select_own_or_platform_admin
  ON public.gym_creation_requests;
CREATE POLICY gym_creation_requests_select_own_or_platform_admin
  ON public.gym_creation_requests
  FOR SELECT TO authenticated
  USING (requester_id = auth.uid() OR public.is_platform_admin());

-- La aplicación solo puede leer sus propias solicitudes; altas y revisiones
-- pasan obligatoriamente por funciones SECURITY DEFINER con validación del servidor.
REVOKE ALL ON public.gym_creation_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.gym_creation_requests TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_gym_request(
  p_name text,
  p_address text,
  p_phone text,
  p_responsible_name text,
  p_website_or_social text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_request_id uuid;
  v_name text := trim(coalesce(p_name, ''));
  v_address text := trim(coalesce(p_address, ''));
  v_phone text := trim(coalesce(p_phone, ''));
  v_responsible text := trim(coalesce(p_responsible_name, ''));
  v_website text := nullif(trim(coalesce(p_website_or_social, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión.';
  END IF;

  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'El nombre del gimnasio debe tener entre 2 y 100 caracteres.';
  END IF;

  IF char_length(v_address) < 5 OR char_length(v_address) > 250 THEN
    RAISE EXCEPTION 'La dirección debe tener entre 5 y 250 caracteres.';
  END IF;
  IF char_length(v_phone) < 7 OR char_length(v_phone) > 25 THEN
    RAISE EXCEPTION 'El teléfono debe tener entre 7 y 25 caracteres.';
  END IF;
  IF char_length(v_responsible) < 2 OR char_length(v_responsible) > 100 THEN
    RAISE EXCEPTION 'Indica el nombre de la persona responsable.';
  END IF;
  IF v_website IS NOT NULL AND char_length(v_website) > 300 THEN
    RAISE EXCEPTION 'El enlace excede la longitud permitida.';
  END IF;
  IF v_website IS NOT NULL AND v_website !~* '^https?://' THEN
    RAISE EXCEPTION 'El enlace debe comenzar con http:// o https://.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gym_creation_requests r
    WHERE r.requester_id = auth.uid() AND r.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Ya tienes una solicitud pendiente de revisión.';
  END IF;

  INSERT INTO public.gym_creation_requests (requester_id, gym_name, gym_address, contact_phone, responsible_name, website_or_social)
  VALUES (auth.uid(), v_name, v_address, v_phone, v_responsible, v_website)
  RETURNING id INTO v_request_id;

  RETURN v_request_id;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_gym_request(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_gym_request(text, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_pending_gym_requests()
RETURNS TABLE (
  request_id uuid,
  requester_id uuid,
  gym_name text,
  gym_address text,
  contact_phone text,
  responsible_name text,
  website_or_social text,
  status text,
  created_at timestamptz,
  requester_name text,
  requester_email text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'No tienes permiso para revisar solicitudes.';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.requester_id,
    r.gym_name,
    r.gym_address,
    r.contact_phone,
    r.responsible_name,
    r.website_or_social,
    r.status,
    r.created_at,
    p.full_name::text,
    u.email::text
  FROM public.gym_creation_requests r
  LEFT JOIN public.profiles p ON p.id = r.requester_id
  LEFT JOIN auth.users u ON u.id = r.requester_id
  WHERE r.status = 'pending'
  ORDER BY r.created_at ASC;
END;
$$;
REVOKE ALL ON FUNCTION public.list_pending_gym_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_pending_gym_requests() TO authenticated;

CREATE OR REPLACE FUNCTION public.review_gym_request(
  p_request_id uuid,
  p_decision text,
  p_review_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_request public.gym_creation_requests%ROWTYPE;
  v_gym_id uuid;
  v_slug text;
  v_invite_code text;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Solo el administrador general puede aprobar o rechazar gimnasios.';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decisión no válida.';
  END IF;

  SELECT * INTO v_request
  FROM public.gym_creation_requests
  WHERE id = p_request_id AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La solicitud no existe o ya fue revisada.';
  END IF;

  IF p_decision = 'approved' THEN
    v_gym_id := gen_random_uuid();
    v_slug := trim(both '-' FROM regexp_replace(lower(trim(v_request.gym_name)), '[^a-z0-9]+', '-', 'g'))
      || '-' || substr(v_gym_id::text, 1, 8);
    v_invite_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

    INSERT INTO public.gyms (id, name, slug, invite_code, created_by)
    VALUES (v_gym_id, v_request.gym_name, v_slug, v_invite_code, v_request.requester_id);

    INSERT INTO public.gym_memberships (gym_id, user_id, role, status)
    VALUES (v_gym_id, v_request.requester_id, 'owner', 'active')
    ON CONFLICT (gym_id, user_id)
    DO UPDATE SET role = 'owner', status = 'active', joined_at = now();

    UPDATE public.gym_creation_requests
    SET status = 'approved',
        review_note = nullif(left(trim(coalesce(p_review_note, '')), 500), ''),
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        gym_id = v_gym_id
    WHERE id = p_request_id;

    RETURN v_gym_id;
  END IF;

  UPDATE public.gym_creation_requests
  SET status = 'rejected',
      review_note = nullif(left(trim(coalesce(p_review_note, '')), 500), ''),
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      gym_id = NULL
  WHERE id = p_request_id;

  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.review_gym_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_gym_request(uuid, text, text) TO authenticated;

-- Cierre de la vía anterior: los usuarios autenticados ya no pueden crear
-- gimnasios directamente mediante create_gym. La aprobación crea el gimnasio
-- dentro de review_gym_request, después de verificar al administrador general.
REVOKE ALL ON FUNCTION public.create_gym(text) FROM PUBLIC, anon, authenticated;
