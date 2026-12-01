-- Compteur public des prestations terminées d'un prestataire.
-- "Booking" n'est pas lisible par un visiteur (RLS). La fonction ne renvoie
-- que le total, et rétablit app.bypass_rls avant de revenir.

CREATE OR REPLACE FUNCTION app.completed_prestation_count(provider_id text)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
  total integer;
  previous text;
BEGIN
  previous := current_setting('app.bypass_rls', true);
  PERFORM set_config('app.bypass_rls', 'true', true);
  BEGIN
    SELECT count(*)::int INTO total
    FROM public."Booking"
    WHERE "providerId" = provider_id
      AND status = 'COMPLETED';
    PERFORM set_config(
      'app.bypass_rls',
      COALESCE(NULLIF(previous, ''), 'false'),
      true
    );
    RETURN total;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config(
      'app.bypass_rls',
      COALESCE(NULLIF(previous, ''), 'false'),
      true
    );
    RAISE;
  END;
END;
$$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tairo_app') THEN
    GRANT EXECUTE ON FUNCTION app.completed_prestation_count(text) TO tairo_app;
  END IF;
END $$;
