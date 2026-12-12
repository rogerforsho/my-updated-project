-- Attendance: allow 'mock_location' as a location status.
-- Android reports when a reading came from a mock-location app; the server records such events as
-- flagged for supervisor review instead of verified. No new column, so the student write allow-lists are unchanged.
ALTER TABLE public.attendance DROP CONSTRAINT IF EXISTS chk_attendance_time_in_location_status;
ALTER TABLE public.attendance ADD CONSTRAINT chk_attendance_time_in_location_status
  CHECK (time_in_location_status IN ('verified', 'flagged_out_of_bounds', 'location_unavailable', 'not_applicable', 'mock_location'));

ALTER TABLE public.attendance DROP CONSTRAINT IF EXISTS chk_attendance_time_out_location_status;
ALTER TABLE public.attendance ADD CONSTRAINT chk_attendance_time_out_location_status
  CHECK (time_out_location_status IN ('verified', 'flagged_out_of_bounds', 'location_unavailable', 'not_applicable', 'mock_location'));
