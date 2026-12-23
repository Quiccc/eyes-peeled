import type { Locale } from '@shared/types';

/**
 * Push notification texts in every language. `{name}` is the other player's @username, `{emoji}` a reaction,
 * `{days}` a streak length, `{rank}` and `{total}` a place on the friends board.
 * Machine-translated first drafts: have a native speaker review them.
 */
export type PushKind =
  | 'daily'
  | 'friend_request'
  | 'friend_accepted'
  | 'passed'
  | 'reaction'
  | 'streak'
  | 'friend_done'
  | 'monthly'
  | 'monthly_won'
  | 'report_actioned'
  | 'review_accepted'
  | 'review_rejected'
  | 'review_kept';

type Text = { title: string; body: string };

export const PUSH_MESSAGES: Record<PushKind, Record<Locale, Text>> = {
  daily: {
    en: { title: 'New words are live 👀', body: 'Three new things to find today. Spot them early for more points!' },
    es: { title: '¡Nuevas palabras! 👀', body: 'Hoy hay tres cosas nuevas que encontrar. ¡Cuanto antes, más puntos!' },
    'pt-BR': { title: 'Palavras novas no ar 👀', body: 'Três coisas novas para encontrar hoje. Quanto antes, mais pontos!' },
    fr: {
      title: 'Nouveaux mots en ligne 👀',
      body: 'Trois nouvelles choses à trouver aujourd’hui. Plus tôt tu les trouves, plus tu gagnes de points !',
    },
    de: { title: 'Neue Wörter sind da 👀', body: 'Heute gibt es drei neue Dinge zu finden. Je früher, desto mehr Punkte!' },
    it: { title: 'Nuove parole online 👀', body: 'Oggi ci sono tre nuove cose da trovare. Prima le trovi, più punti fai!' },
    tr: { title: 'Yeni kelimeler geldi 👀', body: 'Bugün bulman gereken üç yeni şey var. Ne kadar erken, o kadar çok puan!' },
    ru: { title: 'Новые слова уже здесь 👀', body: 'Сегодня нужно найти три новые вещи. Чем раньше, тем больше очков!' },
    id: { title: 'Kata baru sudah tayang 👀', body: 'Ada tiga hal baru untuk ditemukan hari ini. Makin cepat, makin banyak poin!' },
    hi: { title: 'नए शब्द आ गए 👀', body: 'आज ढूँढने के लिए तीन नई चीज़ें हैं। जितनी जल्दी, उतने ज़्यादा अंक!' },
    ja: { title: '新しいワードが公開されました 👀', body: '今日は3つの新しいものを探そう。早く見つけるほどポイントアップ！' },
    ko: { title: '새 단어가 공개됐어요 👀', body: '오늘 찾을 새로운 물건 세 가지! 빨리 찾을수록 점수가 높아요.' },
    'zh-Hans': { title: '新词上线啦 👀', body: '今天有三样新东西等你去找。越早找到，分数越高！' },
  },
  friend_request: {
    en: { title: 'New friend request', body: '{name} wants to hunt with you.' },
    es: { title: 'Nueva solicitud de amistad', body: '{name} quiere cazar contigo.' },
    'pt-BR': { title: 'Novo pedido de amizade', body: '{name} quer caçar com você.' },
    fr: { title: 'Nouvelle demande d’ami', body: '{name} veut chasser avec toi.' },
    de: { title: 'Neue Freundschaftsanfrage', body: '{name} will mit dir auf die Jagd gehen.' },
    it: { title: 'Nuova richiesta di amicizia', body: '{name} vuole andare a caccia con te.' },
    tr: { title: 'Yeni arkadaşlık isteği', body: '{name} seninle avlanmak istiyor.' },
    ru: { title: 'Новая заявка в друзья', body: '{name} хочет охотиться вместе с вами.' },
    id: { title: 'Permintaan teman baru', body: '{name} ingin berburu bersamamu.' },
    hi: { title: 'नई फ़्रेंड रिक्वेस्ट', body: '{name} आपके साथ खोज करना चाहते हैं।' },
    ja: { title: '新しいフレンド申請', body: '{name} さんが一緒に探したがっています。' },
    ko: { title: '새 친구 요청', body: '{name} 님이 함께 찾고 싶어 해요.' },
    'zh-Hans': { title: '新的好友请求', body: '{name} 想和你一起寻宝。' },
  },
  friend_accepted: {
    en: { title: 'You have a new friend', body: '{name} accepted your friend request. See what they found today!' },
    es: { title: 'Tienes un nuevo amigo', body: '{name} aceptó tu solicitud. ¡Mira qué encontró hoy!' },
    'pt-BR': { title: 'Você tem um novo amigo', body: '{name} aceitou seu pedido. Veja o que encontrou hoje!' },
    fr: { title: 'Tu as un nouvel ami', body: '{name} a accepté ta demande. Regarde ses trouvailles du jour !' },
    de: { title: 'Du hast einen neuen Freund', body: '{name} hat deine Anfrage angenommen. Schau, was heute gefunden wurde!' },
    it: { title: 'Hai un nuovo amico', body: '{name} ha accettato la tua richiesta. Guarda cosa ha trovato oggi!' },
    tr: { title: 'Yeni bir arkadaşın var', body: '{name} arkadaşlık isteğini kabul etti. Bugün neler bulduğuna bak!' },
    ru: { title: 'У вас новый друг', body: '{name} принимает вашу заявку. Посмотрите, что найдено сегодня!' },
    id: { title: 'Kamu punya teman baru', body: '{name} menerima permintaan temanmu. Lihat temuannya hari ini!' },
    hi: { title: 'आपका नया दोस्त', body: '{name} ने आपकी रिक्वेस्ट स्वीकार कर ली। देखें आज उन्होंने क्या ढूँढा!' },
    ja: { title: '新しいフレンドができました', body: '{name} さんが申請を承認しました。今日の発見を見てみよう！' },
    ko: { title: '새 친구가 생겼어요', body: '{name} 님이 친구 요청을 수락했어요. 오늘 무엇을 찾았는지 확인해 보세요!' },
    'zh-Hans': { title: '你有了新好友', body: '{name} 接受了你的好友请求。看看 TA 今天找到了什么！' },
  },
  passed: {
    en: { title: 'You’ve been passed! 🏃', body: '{name} just moved ahead of you on the friends board.' },
    es: { title: '¡Te han adelantado! 🏃', body: '{name} acaba de superarte en la tabla de amigos.' },
    'pt-BR': { title: 'Você foi ultrapassado! 🏃', body: '{name} acabou de passar você no ranking de amigos.' },
    fr: { title: 'On t’a dépassé ! 🏃', body: '{name} vient de passer devant toi au classement des amis.' },
    de: { title: 'Du wurdest überholt! 🏃', body: '{name} ist dir in der Freundesrangliste gerade vorbeigezogen.' },
    it: { title: 'Ti hanno superato! 🏃', body: '{name} ti ha appena superato nella classifica degli amici.' },
    tr: { title: 'Geçildin! 🏃', body: '{name} arkadaş sıralamasında az önce seni geçti.' },
    ru: { title: 'Вас обогнали! 🏃', body: '{name} только что обходит вас в рейтинге друзей.' },
    id: { title: 'Kamu tersalip! 🏃', body: '{name} baru saja menyalipmu di papan peringkat teman.' },
    hi: { title: 'आप पीछे रह गए! 🏃', body: '{name} अभी-अभी दोस्तों के लीडरबोर्ड पर आपसे आगे निकल गए।' },
    ja: { title: '抜かれました！🏃', body: '{name} さんがフレンドランキングであなたを追い抜きました。' },
    ko: { title: '추월당했어요! 🏃', body: '{name} 님이 친구 순위에서 방금 앞질렀어요.' },
    'zh-Hans': { title: '你被超越了！🏃', body: '{name} 刚刚在好友榜上超过了你。' },
  },
  reaction: {
    en: { title: 'New reaction {emoji}', body: '{name} reacted to your find.' },
    es: { title: 'Nueva reacción {emoji}', body: '{name} reaccionó a tu hallazgo.' },
    'pt-BR': { title: 'Nova reação {emoji}', body: '{name} reagiu ao seu achado.' },
    fr: { title: 'Nouvelle réaction {emoji}', body: '{name} a réagi à ta trouvaille.' },
    de: { title: 'Neue Reaktion {emoji}', body: '{name} hat auf deinen Fund reagiert.' },
    it: { title: 'Nuova reazione {emoji}', body: '{name} ha reagito alla tua scoperta.' },
    tr: { title: 'Yeni tepki {emoji}', body: '{name} bulduğuna tepki verdi.' },
    ru: { title: 'Новая реакция {emoji}', body: '{name} реагирует на вашу находку.' },
    id: { title: 'Reaksi baru {emoji}', body: '{name} bereaksi pada temuanmu.' },
    hi: { title: 'नई प्रतिक्रिया {emoji}', body: '{name} ने आपकी खोज पर प्रतिक्रिया दी।' },
    ja: { title: '新しいリアクション {emoji}', body: '{name} さんがあなたの発見にリアクションしました。' },
    ko: { title: '새 반응 {emoji}', body: '{name} 님이 내 발견에 반응했어요.' },
    'zh-Hans': { title: '新回应 {emoji}', body: '{name} 回应了你的发现。' },
  },
  streak: {
    en: { title: 'Keep your {days}-day streak 🔥', body: 'Find one of today’s words before the reset to keep it going.' },
    es: { title: '¡Mantén tu racha de {days} días! 🔥', body: 'Encuentra una de las palabras de hoy antes del reinicio para no perderla.' },
    'pt-BR': { title: 'Mantenha sua sequência de {days} dias 🔥', body: 'Encontre uma das palavras de hoje antes do reinício para não perdê-la.' },
    fr: { title: 'Garde ta série de {days} jours 🔥', body: 'Trouve un des mots du jour avant la réinitialisation pour la prolonger.' },
    de: { title: 'Halte deine {days}-Tage-Serie 🔥', body: 'Finde vor dem Reset eines der heutigen Wörter, damit sie weiterläuft.' },
    it: { title: 'Mantieni la tua serie di {days} giorni 🔥', body: 'Trova una delle parole di oggi prima del reset per non perderla.' },
    tr: { title: '{days} günlük serini koru 🔥', body: 'Seriyi sürdürmek için sıfırlanmadan önce bugünkü kelimelerden birini bul.' },
    ru: { title: 'Сохраните свою серию 🔥', body: 'Вы играете {days} дн. подряд. Найдите одно из сегодняшних слов до сброса, чтобы не прервать серию.' },
    id: { title: 'Pertahankan streak {days} harimu 🔥', body: 'Temukan satu kata hari ini sebelum reset agar streak-mu tetap berjalan.' },
    hi: { title: 'अपनी {days} दिन की स्ट्रीक बचाएँ 🔥', body: 'स्ट्रीक जारी रखने के लिए रीसेट से पहले आज का एक शब्द ढूँढें।' },
    ja: { title: '{days}日連続記録をキープしよう 🔥', body: 'リセット前に今日のワードを1つ見つけて、記録をつなげよう。' },
    ko: { title: '{days}일 연속 기록을 지켜요 🔥', body: '초기화 전에 오늘의 단어 하나를 찾아 기록을 이어가세요.' },
    'zh-Hans': { title: '保持你的 {days} 天连续记录 🔥', body: '在重置前找到今天的任意一个词，让记录继续。' },
  },
  friend_done: {
    en: { title: '{name} finished today’s hunt 🎯', body: 'They found every word. Can you keep up?' },
    es: { title: '{name} completó la búsqueda de hoy 🎯', body: 'Encontró todas las palabras. ¿Puedes seguirle el ritmo?' },
    'pt-BR': { title: '{name} terminou a caçada de hoje 🎯', body: 'Encontrou todas as palavras. Você consegue acompanhar?' },
    fr: { title: '{name} a fini la chasse du jour 🎯', body: 'Tous les mots sont trouvés. Sauras-tu suivre ?' },
    de: { title: '{name} hat die heutige Jagd geschafft 🎯', body: 'Alle Wörter gefunden. Hältst du mit?' },
    it: { title: '{name} ha completato la caccia di oggi 🎯', body: 'Ha trovato tutte le parole. Riesci a stare al passo?' },
    tr: { title: '{name} bugünkü avı tamamladı 🎯', body: 'Bütün kelimeleri buldu. Sen de yetişebilir misin?' },
    ru: { title: '{name} завершает сегодняшнюю охоту 🎯', body: 'Все слова найдены. Сможете не отстать?' },
    id: { title: '{name} menyelesaikan perburuan hari ini 🎯', body: 'Semua kata sudah ditemukan. Bisakah kamu menyusul?' },
    hi: { title: '{name} ने आज की खोज पूरी कर ली 🎯', body: 'सारे शब्द मिल गए। क्या आप बराबरी कर पाएँगे?' },
    ja: { title: '{name} さんが今日のハントをコンプリート 🎯', body: 'すべてのワードを見つけました。あなたも続こう！' },
    ko: { title: '{name} 님이 오늘의 사냥을 완료했어요 🎯', body: '모든 단어를 찾았어요. 따라잡을 수 있나요?' },
    'zh-Hans': { title: '{name} 完成了今天的寻宝 🎯', body: '所有词都找到了。你能跟上吗？' },
  },
  monthly: {
    en: { title: 'Last month’s results 🏅', body: 'You finished #{rank} of {total} among your friends. A new month has started!' },
    es: { title: 'Resultados del mes pasado 🏅', body: 'Quedaste en el puesto {rank} de {total} entre tus amigos. ¡Empieza un nuevo mes!' },
    'pt-BR': { title: 'Resultados do mês passado 🏅', body: 'Você ficou em {rank}º de {total} entre seus amigos. Um novo mês começou!' },
    fr: { title: 'Résultats du mois dernier 🏅', body: 'Tu as fini à la place {rank} sur {total} parmi tes amis. Un nouveau mois commence !' },
    de: { title: 'Ergebnis vom letzten Monat 🏅', body: 'Platz {rank} von {total} unter deinen Freunden. Ein neuer Monat hat begonnen!' },
    it: { title: 'Risultati del mese scorso 🏅', body: 'Hai chiuso al {rank}º posto su {total} tra i tuoi amici. È iniziato un nuovo mese!' },
    tr: { title: 'Geçen ayın sonuçları 🏅', body: 'Arkadaşların arasında {total} kişide {rank}. oldun. Yeni ay başladı!' },
    ru: { title: 'Итоги прошлого месяца 🏅', body: 'Вы на {rank}-м месте из {total} среди друзей. Начался новый месяц!' },
    id: { title: 'Hasil bulan lalu 🏅', body: 'Kamu di peringkat {rank} dari {total} di antara temanmu. Bulan baru sudah dimulai!' },
    hi: { title: 'पिछले महीने के नतीजे 🏅', body: 'दोस्तों में आप {total} में से {rank} नंबर पर रहे। नया महीना शुरू हो गया!' },
    ja: { title: '先月の結果 🏅', body: 'フレンド{total}人中{rank}位でした。新しい月が始まりました！' },
    ko: { title: '지난달 결과 🏅', body: '친구 {total}명 중 {rank}위를 했어요. 새로운 달이 시작됐어요!' },
    'zh-Hans': { title: '上月成绩 🏅', body: '你在 {total} 位好友中排名第 {rank}。新的一个月开始了！' },
  },
  monthly_won: {
    en: { title: 'You won last month! 🏆', body: 'You finished #1 of {total} among your friends. Can you defend your crown?' },
    es: { title: '¡Ganaste el mes pasado! 🏆', body: 'Quedaste en el puesto 1 de {total} entre tus amigos. ¿Podrás defender la corona?' },
    'pt-BR': { title: 'Você venceu o mês passado! 🏆', body: 'Você ficou em 1º de {total} entre seus amigos. Consegue defender a coroa?' },
    fr: { title: 'Tu as gagné le mois dernier ! 🏆', body: 'Tu as fini à la 1re place sur {total} parmi tes amis. Sauras-tu garder ta couronne ?' },
    de: { title: 'Du hast den letzten Monat gewonnen! 🏆', body: 'Platz 1 von {total} unter deinen Freunden. Kannst du deine Krone verteidigen?' },
    it: { title: 'Hai vinto il mese scorso! 🏆', body: 'Hai chiuso al primo posto su {total} tra i tuoi amici. Riuscirai a difendere la corona?' },
    tr: { title: 'Geçen ayı kazandın! 🏆', body: 'Arkadaşların arasında {total} kişide birinci oldun. Tacını koruyabilecek misin?' },
    ru: { title: 'Победа в прошлом месяце! 🏆', body: 'Вы на 1-м месте из {total} среди друзей. Сможете удержать корону?' },
    id: { title: 'Kamu juara bulan lalu! 🏆', body: 'Kamu peringkat 1 dari {total} di antara temanmu. Bisakah kamu mempertahankan mahkota?' },
    hi: { title: 'पिछला महीना आपने जीता! 🏆', body: 'दोस्तों में आप {total} में से पहले नंबर पर रहे। क्या आप ताज बचा पाएँगे?' },
    ja: { title: '先月は1位でした！🏆', body: 'フレンド{total}人中1位！王座を守れるかな？' },
    ko: { title: '지난달 1등이에요! 🏆', body: '친구 {total}명 중 1위를 했어요. 왕관을 지킬 수 있을까요?' },
    'zh-Hans': { title: '你赢得了上个月！🏆', body: '你在 {total} 位好友中排名第一。能卫冕吗？' },
  },
  report_actioned: {
    en: { title: 'Thanks for your report', body: 'We looked into something you reported and took action.' },
    es: { title: 'Gracias por tu denuncia', body: 'Revisamos algo que denunciaste y tomamos medidas.' },
    'pt-BR': { title: 'Obrigado pela denúncia', body: 'Analisamos algo que você denunciou e tomamos providências.' },
    fr: { title: 'Merci pour ton signalement', body: 'Nous avons examiné un contenu que tu as signalé et avons agi.' },
    de: { title: 'Danke für deine Meldung', body: 'Wir haben uns etwas angesehen, das du gemeldet hast, und gehandelt.' },
    it: { title: 'Grazie per la segnalazione', body: 'Abbiamo esaminato qualcosa che hai segnalato e siamo intervenuti.' },
    tr: { title: 'Bildirimin için teşekkürler', body: 'Bildirdiğin bir şeyi inceledik ve gereğini yaptık.' },
    ru: { title: 'Спасибо за жалобу', body: 'Мы проверили то, на что вы пожаловались, и приняли меры.' },
    id: { title: 'Terima kasih atas laporanmu', body: 'Kami telah memeriksa sesuatu yang kamu laporkan dan mengambil tindakan.' },
    hi: { title: 'रिपोर्ट के लिए धन्यवाद', body: 'आपने जो रिपोर्ट किया था, हमने उसकी जाँच की और कार्रवाई की।' },
    ja: { title: '報告ありがとうございます', body: 'あなたが報告した内容を確認し、対応しました。' },
    ko: { title: '신고해 주셔서 감사해요', body: '신고하신 내용을 확인하고 조치했어요.' },
    'zh-Hans': { title: '感谢你的举报', body: '我们查看了你举报的内容，并已采取措施。' },
  },
  review_accepted: {
    en: { title: 'Your photo counts! 🎉', body: 'We checked the photo you asked us to look at: it counts now, points included.' },
    es: { title: '¡Tu foto cuenta! 🎉', body: 'Revisamos la foto que nos pediste: ahora cuenta, con sus puntos.' },
    'pt-BR': { title: 'Sua foto conta! 🎉', body: 'Verificamos a foto que você pediu: agora ela conta, com os pontos.' },
    fr: { title: 'Ta photo compte ! 🎉', body: 'Nous avons vérifié la photo que tu nous as signalée : elle compte maintenant, points compris.' },
    de: { title: 'Dein Foto zählt! 🎉', body: 'Wir haben das Foto geprüft, das du gemeldet hast: Es zählt jetzt, samt Punkten.' },
    it: { title: 'La tua foto vale! 🎉', body: 'Abbiamo controllato la foto che ci hai segnalato: ora vale, punti compresi.' },
    tr: { title: 'Fotoğrafın sayıldı! 🎉', body: 'Bakmamızı istediğin fotoğrafı inceledik: artık sayılıyor, puanlarıyla birlikte.' },
    ru: { title: 'Фото засчитано! 🎉', body: 'Мы проверили фото, о котором вы сообщили: теперь оно засчитано вместе с очками.' },
    id: { title: 'Fotomu dihitung! 🎉', body: 'Kami memeriksa foto yang kamu minta: sekarang dihitung, lengkap dengan poinnya.' },
    hi: { title: 'आपकी फ़ोटो गिनी गई! 🎉', body: 'आपने जो फ़ोटो जाँचने को कहा था, वह अब गिनी जाएगी, अंक समेत।' },
    ja: { title: '写真がカウントされました！🎉', body: '確認を依頼された写真をチェックしました。ポイント付きでカウントされます。' },
    ko: { title: '사진이 인정됐어요! 🎉', body: '확인을 요청한 사진을 검토했어요. 이제 점수와 함께 인정돼요.' },
    'zh-Hans': { title: '你的照片算数啦！🎉', body: '我们检查了你让我们看的照片：现在算数了，分数也加上了。' },
  },
  review_rejected: {
    en: { title: 'We checked your photo', body: "On a second look, the photo you reported doesn't count. Try another one!" },
    es: { title: 'Revisamos tu foto', body: 'Tras revisarla de nuevo, la foto que reportaste no cuenta. ¡Prueba con otra!' },
    'pt-BR': { title: 'Verificamos sua foto', body: 'Olhando de novo, a foto que você enviou para revisão não conta. Tente outra!' },
    fr: { title: 'Nous avons vérifié ta photo', body: 'Après un second examen, la photo que tu as signalée ne compte pas. Essaie-en une autre !' },
    de: { title: 'Wir haben dein Foto geprüft', body: 'Beim zweiten Hinsehen zählt das gemeldete Foto nicht. Versuch ein anderes!' },
    it: { title: 'Abbiamo controllato la tua foto', body: 'A un secondo controllo, la foto che hai segnalato non vale. Provane un’altra!' },
    tr: { title: 'Fotoğrafını kontrol ettik', body: 'Tekrar baktık: bildirdiğin fotoğraf sayılmıyor. Başka bir tane dene!' },
    ru: { title: 'Мы проверили ваше фото', body: 'При повторной проверке фото, о котором вы сообщили, не засчитано. Попробуйте другое!' },
    id: { title: 'Kami memeriksa fotomu', body: 'Setelah dilihat lagi, foto yang kamu laporkan tidak dihitung. Coba foto lain!' },
    hi: { title: 'हमने आपकी फ़ोटो जाँची', body: 'दोबारा देखने पर, आपकी रिपोर्ट की गई फ़ोटो नहीं गिनी जाएगी। दूसरी आज़माएँ!' },
    ja: { title: '写真を確認しました', body: '再確認の結果、報告された写真はカウントされません。別の写真で試してね！' },
    ko: { title: '사진을 확인했어요', body: '다시 확인해 보니 신고한 사진은 인정되지 않아요. 다른 사진으로 해 보세요!' },
    'zh-Hans': { title: '我们检查了你的照片', body: '再次检查后，你反馈的照片不算数。换一张试试吧！' },
  },
  review_kept: {
    en: { title: 'We checked your photo', body: 'We looked at the photo you reported: the result stays as it was.' },
    es: { title: 'Revisamos tu foto', body: 'Revisamos la foto que reportaste: el resultado se mantiene.' },
    'pt-BR': { title: 'Verificamos sua foto', body: 'Analisamos a foto que você enviou para revisão: o resultado continua o mesmo.' },
    fr: { title: 'Nous avons vérifié ta photo', body: 'Nous avons examiné la photo que tu as signalée : le résultat reste le même.' },
    de: { title: 'Wir haben dein Foto geprüft', body: 'Wir haben uns das gemeldete Foto angesehen: Das Ergebnis bleibt, wie es war.' },
    it: { title: 'Abbiamo controllato la tua foto', body: 'Abbiamo esaminato la foto che hai segnalato: il risultato resta invariato.' },
    tr: { title: 'Fotoğrafını kontrol ettik', body: 'Bildirdiğin fotoğrafa baktık: sonuç olduğu gibi kalıyor.' },
    ru: { title: 'Мы проверили ваше фото', body: 'Мы посмотрели фото, о котором вы сообщили: результат остаётся прежним.' },
    id: { title: 'Kami memeriksa fotomu', body: 'Kami sudah melihat foto yang kamu laporkan: hasilnya tetap sama.' },
    hi: { title: 'हमने आपकी फ़ोटो जाँची', body: 'हमने आपकी रिपोर्ट की गई फ़ोटो देखी: नतीजा वही रहेगा।' },
    ja: { title: '写真を確認しました', body: '報告された写真を確認しました。結果は変わりません。' },
    ko: { title: '사진을 확인했어요', body: '신고한 사진을 확인했어요. 결과는 그대로예요.' },
    'zh-Hans': { title: '我们检查了你的照片', body: '我们查看了你反馈的照片：结果保持不变。' },
  },
};

const fill = (template: string, params: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => params[key] ?? match);

export function pushText(kind: PushKind, locale: Locale, params: Record<string, string> = {}): Text {
  const text = PUSH_MESSAGES[kind][locale] ?? PUSH_MESSAGES[kind].en;
  return { title: fill(text.title, params), body: fill(text.body, params) };
}
