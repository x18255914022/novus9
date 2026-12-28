/** Ошибка «игрок не найден»: маршрут отвечает 401, как при недействительной сессии. */
export class PlayerNotFoundError extends Error {
  constructor(playerId: string) {
    super(`игрок не найден: ${playerId}`);
    this.name = 'PlayerNotFoundError';
  }
}
