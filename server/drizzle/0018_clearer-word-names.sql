-- Clearer names for seed words whose first-draft translation also means something else (German "Drachen" is a dragon
-- too, and "clock" was a word for wristwatches in ten languages). Names corrected in the admin panel are left alone.
UPDATE "words" w SET "translations" = w."translations" || f.new
FROM (
	SELECT cur."id", jsonb_object_agg(x.locale, x.new) AS new
	FROM (VALUES
		('clock', 'es', 'reloj', 'reloj de pared'),
		('clock', 'pt-BR', 'relógio', 'relógio de parede'),
		('clock', 'de', 'Uhr', 'Wanduhr'),
		('clock', 'ja', '時計', '掛け時計'),
		('clock', 'ko', '시계', '벽시계'),
		('clock', 'ru', 'часы', 'настенные часы'),
		('clock', 'it', 'orologio', 'orologio da parete'),
		('clock', 'tr', 'saat', 'duvar saati'),
		('clock', 'id', 'jam', 'jam dinding'),
		('clock', 'hi', 'घड़ी', 'दीवार घड़ी'),
		('backpack', 'hi', 'बैग', 'बैकपैक'),
		('vase', 'it', 'vaso', 'vaso portafiori'),
		('remote', 'es', 'mando a distancia', 'control remoto'),
		('remote', 'id', 'remote', 'remote TV'),
		('bench', 'es', 'banco', 'banco para sentarse'),
		('bench', 'pt-BR', 'banco', 'banco de praça'),
		('bench', 'de', 'Bank', 'Sitzbank'),
		('fire hydrant', 'es', 'boca de incendios', 'hidrante'),
		('fire hydrant', 'ja', '消火栓', '屋外消火栓'),
		('fire hydrant', 'ko', '소화전', '옥외 소화전'),
		('fire hydrant', 'tr', 'yangın musluğu', 'yangın hidrantı'),
		('snowboard', 'zh-Hans', '滑雪板', '单板滑雪板'),
		('kite', 'de', 'Drachen', 'Flugdrachen'),
		('suitcase', 'pt-BR', 'mala', 'mala de viagem'),
		('car', 'es', 'coche', 'automóvil')
	) AS x(label, locale, old, new)
	JOIN "words" cur ON cur."label" = x.label AND cur."translations" ->> x.locale = x.old
	GROUP BY cur."id"
) f
WHERE w."id" = f."id";
