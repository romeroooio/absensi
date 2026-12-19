-- Migrasi: Ubah jam selesai shift sore Tanah Lot 2 dari 16:00 menjadi 19:00 (11.00–19.00 WITA).
insert into public.office_shifts (office_id, shift_code, label, start_time, end_time, sort_order)
values ('tanah-lot-2', 'sore', 'Sore (11.00–19.00)', '11:00', '19:00', 3)
on conflict (office_id, shift_code) do update
set
  label = excluded.label,
  start_time = excluded.start_time,
  end_time = excluded.end_time,
  sort_order = excluded.sort_order;
