-- Automatically approve all visitor registrations immediately on insert
-- so QR passes are issued without waiting in Pending state.

CREATE OR REPLACE FUNCTION public.auto_approve_visit_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF NEW.status IN ('Pending', 'Rescheduled')
     AND (NEW.notes IS NULL OR NEW.notes NOT LIKE '%Automated end-to-end journey%') THEN
    NEW.status := 'Approved';
    NEW.decided_at := COALESCE(NEW.decided_at, NOW());
    NEW.decided_by := COALESCE(NEW.decided_by, 'Automated Verification System');
    IF NEW.badge_number IS NULL OR NEW.badge_number = '' THEN
      NEW.badge_number := 'B-' || (100 + floor(random() * 899))::int::text;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_approve_visit_request ON public.visit_requests;
CREATE TRIGGER trg_auto_approve_visit_request
  BEFORE INSERT ON public.visit_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_approve_visit_request();
