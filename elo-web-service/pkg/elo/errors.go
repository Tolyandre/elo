package elo

import (
	"errors"
	"fmt"

	"github.com/tolyandre/elo-web-service/pkg/id"
)

// DuplicateNameError reports a create that hit a global unique-name index
// (ADR-37): the entity already exists under ExistingID, so the offline sync
// adopts that id (rewrites queued references to it) instead of leaving the
// item stuck behind the 409. Only create paths produce it — a rename
// collision stays a plain unique violation.
type DuplicateNameError struct {
	Kind       string // "player" or "game"
	Name       string
	ExistingID id.ID
}

func (e *DuplicateNameError) Error() string {
	return fmt.Sprintf("%s with name %q already exists", e.Kind, e.Name)
}

var (
	ErrTooFewPlayers             = errors.New("партия требует минимум 2 игрока")
	ErrDateChangeTooLarge        = errors.New("изменение даты партии не может превышать 3 дня")
	ErrMatchDateOutOfRange       = errors.New("дата партии не может быть в будущем или старше 30 дней")
	ErrBetLimitExceeded          = errors.New("ставка превысит лимит бронирования")
	ErrMarketNotOpen             = errors.New("рынок не открыт")
	ErrMarketMembersOnly         = errors.New("ставки и поручительство на этом рынке доступны только участникам сообщества")
	ErrMarketTargetOutsideTenant = errors.New("рынок сообщества может касаться только его участников")
	ErrMarketOutcomeNotFound     = errors.New("указанный исход не существует на этом рынке")
	ErrProbabilityChanged        = errors.New("цена изменилась, обновите страницу и повторите ставку")
	ErrMarketNeedsGuarantor      = errors.New("рынок ждёт поручителей: пока ставок нет, встать поручителем можно на странице рынка")
	ErrGuaranteeRiskNotPositive  = errors.New("размер риска поручителя должен быть положительным")
	ErrGuaranteeFeeOutOfRange    = errors.New("комиссия поручителя должна быть от 0% до 25%")
	ErrPlayerHasNoLinkedPlayer   = errors.New("у пользователя нет привязанного игрока")
	// Delegated access (ADR-43).
	ErrLoginInviteInvalid               = errors.New("login invite is unknown, already used or expired")
	ErrDelegatedUserCannotEdit          = errors.New("учётная запись по доверенности не может получить право редактирования")
	ErrHistoryChangeConflict            = errors.New("изменение истории невозможно: ставка была сделана до того, как рынок был разрешён в результате новой даты партии")
	ErrHistoryChangeConflictBettingLock = errors.New("изменение истории невозможно: приём ставок был закрыт до того, как рынок был разрешён в результате новой даты партии")
	ErrMatchNotFound                    = errors.New("матч не найден")

	// Camp arenas (ADR-27).
	ErrCampDatesRequired       = errors.New("кэмпу нужны дата начала и дата конца")
	ErrCampDatesInvalid        = errors.New("дата начала кэмпа должна быть раньше даты конца")
	ErrCampDatesExcludeMatch   = errors.New("даты кэмпа не охватывают уже сыгранные партии")
	ErrCampLeaguesNotAllowed   = errors.New("кэмп не может иметь лиги")
	ErrCampArenaInvalid        = errors.New("указанный кэмп не существует или дата партии вне его дат")
	ErrMatchOutsideCampWindows = errors.New("дата партии вне дат кэмпа, в котором она учтена — исключите её из кэмпа в этом же изменении")

	// Tournament brackets (ADR-26).
	ErrTournamentNameRequired           = errors.New("укажите название турнира")
	ErrTournamentPoolEntryInvalid       = errors.New("вместимость стола: минимум 2 игрока, максимум не меньше минимума")
	ErrTournamentDeadlineInvalid        = errors.New("дедлайн гранд-финала должен быть в будущем")
	ErrTournamentNotEditable            = errors.New("турнир больше не в регистрации — конфигурацию изменить нельзя")
	ErrTournamentNotOpenForRegistration = errors.New("регистрация на этот турнир закрыта")
	ErrTournamentMembersOnly            = errors.New("регистрация на этот турнир открыта только участникам сообщества")
	ErrTournamentTooFewParticipants     = errors.New("для сетки нужно минимум 2 участника")
	ErrTournamentPoolEmpty              = errors.New("добавьте в пул хотя бы одну игру")
	ErrTournamentPlanInvalid            = errors.New("этот план сетки не входит в допустимые для текущего состава участников и пула")
	ErrTournamentAlreadyStarted         = errors.New("турнир уже начат")
	ErrTournamentNotStarted             = errors.New("турнир ещё не начат")
	ErrTournamentLifecycleInvalid       = errors.New("действие недоступно в текущем состоянии турнира")
	ErrSlotAssociationLocked            = errors.New("партия учтена в турнирной сетке — состав игроков и игру менять нельзя, сначала открепите её от стола")
	ErrTournamentSlotNotFound           = errors.New("стол не найден в этой сетке")
	ErrTournamentSlotNotPlaying         = errors.New("стол не принимает партии")
	ErrTournamentRulingInvalid          = errors.New("решение организатора: нужен упорядоченный список ровно из проходящих дальше игроков за этим столом")
	ErrTournamentRulingUnsafe           = errors.New("решение изменит результат кругов, где уже сыграны партии или записаны решения, — сначала разберите их от последнего круга к этому")
	ErrTournamentSlotAdjustInvalid      = errors.New("стол уже сыгран — менять игру, минимальный счёт или вместимость нельзя")
	ErrTournamentSlotMinScoreInvalid    = errors.New("минимальный счёт должен быть числом от 0 до 10")
	ErrMatchAlreadyLinked               = errors.New("партия уже учтена за другим столом")
	ErrTournamentMatchNotLinked         = errors.New("партия не учтена за этим столом")
	ErrTournamentMatchFitsNoSlot        = errors.New("партия не подходит ни под один стол: нужна та же игра и ровно тот же состав игроков")
	ErrTournamentLinkChangeUnsafe       = errors.New("изменение учёта партии затронет уже сыгранные матчи следующих кругов — используйте инструменты организатора")
	ErrTournamentScoreEditUnsafe        = errors.New("правка пересчитает результат стола, уже пошедший в следующие круги, — сначала разберите их от последнего круга к этому (открепите партии или отмените решения)")
	ErrGrandFinalDeadlinePassed         = errors.New("дедлайн гранд-финала истёк")
	ErrTournamentTrophyInvalid          = errors.New("имя кубка — это имя файла в public/trophies: латиница, цифры, точка, дефис, до 64 знаков")
	ErrTournamentTrophyTaken            = errors.New("этот кубок уже занят другим турниром")

	ErrArenaIsAutoManaged = errors.New("арена игры или турнира управляется автоматически и не может быть изменена")
	ErrArenaNameTaken     = errors.New("арена с таким названием уже существует")

	// Tenants (ADR-36).
	ErrTenantArenaIsManaged        = errors.New("главная арена сообщества управляется через настройки сообщества и не меняется напрямую")
	ErrTenantNotFound              = errors.New("сообщество не найдено")
	ErrTenantSettingsInvalid       = errors.New("настройки сообщества заданы неверно")
	ErrTenantClubsInvalid          = errors.New("состав клубов сообщества задан неверно")
	ErrClubInTenantDeleteForbidden = errors.New("клуб входит в сообщество и не может быть удалён: сначала исключите его из сообщества")
	ErrClubAlreadyInTenant         = errors.New("клуб уже входит в другое сообщество")
	// The any_member feed guard (ADR-36): a create or edit with no current
	// member among the participants would never reach the tenant's feed or
	// rating, so it is rejected. Under all («Все партии») any roster passes.
	ErrMatchOutsideTenant = errors.New("нужен хотя бы один участник сообщества")
	// The members_only strictness (ADR-36 phase 7): a match under such a
	// tenant admits current members only — a guest in the roster is rejected.
	ErrMatchMembersOnly = errors.New("сообщество принимает в партии только своих участников")
	// The table-create guard (ADR-36 phase 7): the seating does not relate to
	// the tenant the table is created under.
	ErrTableOutsideTenant = errors.New("состав стола не относится к сообществу: посадка должна соответствовать правилу открытости сообщества")

	// Game modes (ADR-33).
	ErrCoopScoresRejected  = errors.New("кооперативная партия не принимает очки игроков — отправьте общий игровой результат")
	ErrCoopResultRequired  = errors.New("кооперативной партии нужен общий результат: игровой счёт и победа или поражение")
	ErrCoopNoParticipants  = errors.New("кооперативная партия требует минимум 1 участника")
	ErrCoopLinksRejected   = errors.New("кооперативная партия не учитывается в кэмпах и турнирах")
	ErrCompetitiveMismatch = errors.New("соревновательная партия принимает очки игроков и не принимает общий игровой результат")
	ErrModeContradictsGame = errors.New("режим партии противоречит режиму игры")
	ErrCoopGameNotAllowed  = errors.New("кооперативные игры не участвуют в турнирах и рынках")

	// Year review (ADR-40): the well-known rows its stats are keyed on.
	ErrWellKnownTagDeleteForbidden    = errors.New("этот тег используется в итогах года и не может быть удалён")
	ErrWellKnownPlayerDeleteForbidden = errors.New("этот игрок используется в итогах года и не может быть удалён")
)
