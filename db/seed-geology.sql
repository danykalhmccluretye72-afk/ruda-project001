-- Демо-блоки для раздела «Геология». Повторный запуск безопасен: существующие коды пропускаются.
DO $$
DECLARE
  b record;
  new_id integer;
  s integer;
  drop_pct numeric[] := ARRAY[0, 0, 0.017, 0.023, 0.030, 0.043, 0.049];
  ton_k numeric[] := ARRAY[1.000, 1.000, 1.008, 1.015, 1.021, 1.021, 1.021];
  sources text[] := ARRAY[
    'Блочная модель RC', 'План горных работ', 'Опробование шлама скважин',
    'Маркшейдерский замер', 'Опробование склада', 'Пробы с автосамосвалов', 'Пробы с рудных складов'
  ];
  people text[] := ARRAY['Иванов А.А.', 'Петров С.В.', 'Сидоров К.Н.'];
  st text;
  day date;
BEGIN
  FOR b IN
    SELECT * FROM (VALUES
      ('КРК-12-730-1', 'Северный',    3.00, 30.0, 1222000, 5, 0,  1.00, false, DATE '2025-05-15'),
      ('КРК-12-730-2', 'Северный',    2.80, 27.5,  984000, 7, 0, -0.30, true,  DATE '2025-05-10'),
      ('КРК-12-731-1', 'Центральный', 3.20, 31.0, 1105000, 4, 0,  1.40, false, DATE '2025-05-18'),
      ('КРК-12-732-1', 'Южный',       2.60, 26.0,  876000, 7, 0, -0.50, true,  DATE '2025-05-08'),
      ('КРК-12-733-1', 'Южный',       3.10, 32.0, 1340000, 5, 6,  2.10, false, DATE '2025-05-12'),
      ('КРК-12-734-1', 'Центральный', 2.90, 28.0,  950000, 0, 0,  1.00, false, DATE '2025-05-20'),
      ('КРК-12-735-1', 'Северный',    3.40, 33.5, 1410000, 2, 0,  0.80, false, DATE '2025-05-22'),
      ('КРК-12-736-1', 'Центральный', 2.75, 27.0, 1020000, 6, 0,  0.60, false, DATE '2025-05-14')
    ) AS t(code, area, au, ag, ton, ready_n, attention_stage, drop_k, confirmed, start_on)
  LOOP
    INSERT INTO geo_blocks (code, area, period_from, period_to, created_by, confirmed_at, confirmed_by)
    VALUES (
      b.code, b.area, DATE '2025-05-01', DATE '2025-05-31', 'Демо-данные',
      CASE WHEN b.confirmed THEN TIMESTAMPTZ '2025-05-31 16:45+03' END,
      CASE WHEN b.confirmed THEN 'Иванов А.А.' END
    )
    ON CONFLICT (code) DO NOTHING
    RETURNING id INTO new_id;

    CONTINUE WHEN new_id IS NULL;

    FOR s IN 1..7 LOOP
      IF s = b.attention_stage THEN
        st := 'attention';
      ELSIF s <= b.ready_n THEN
        st := 'ready';
      ELSIF s = b.ready_n + 1 THEN
        st := 'in_progress';
      ELSE
        st := 'empty';
      END IF;

      day := b.start_on + (s - 1);

      IF st = 'empty' THEN
        INSERT INTO geo_stage_records (block_id, stage, status, updated_by)
        VALUES (new_id, s, st, 'Демо-данные');
      ELSE
        INSERT INTO geo_stage_records (
          block_id, stage, status, au_grade, ag_grade, tonnage_t, sample_count,
          responsible, measured_on, source, comment, updated_at, updated_by
        ) VALUES (
          new_id, s, st,
          round(b.au * (1 - drop_pct[s] * b.drop_k), 3),
          round(b.ag * (1 - drop_pct[s] * b.drop_k), 2),
          round(b.ton * ton_k[s]),
          CASE WHEN s <= 2 THEN NULL ELSE 40 + s * 12 END,
          people[1 + (s + length(b.code)) % 3],
          day,
          sources[s],
          CASE WHEN st = 'attention' THEN 'Расхождение с пробами склада выше допуска, нужна перепроверка.' END,
          day::timestamptz + interval '14 hours',
          people[1 + (s + length(b.code)) % 3]
        );
      END IF;
    END LOOP;

    INSERT INTO geo_history (block_id, stage, at, user_name, action)
    VALUES (new_id, NULL, b.start_on::timestamptz + interval '9 hours', 'Демо-данные', 'Блок создан');

    IF b.ready_n >= 5 THEN
      INSERT INTO geo_comments (block_id, stage, body, author, created_at)
      VALUES (
        new_id, NULL,
        'Незначительное снижение содержаний на финальном этапе. Причина — характеристика руды в блоке.',
        'Иванов А.А.', b.start_on::timestamptz + interval '2 days 17 hours'
      );
    END IF;
  END LOOP;
END $$;
