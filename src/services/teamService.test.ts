import { doc, getDocs, setDoc } from 'firebase/firestore';
import { auth } from '@/firebase';
import { getTeamsInRegion, requestToJoinTeam } from './teamService';

jest.mock('@/firebase', () => ({ auth: { currentUser: { uid: 'player-1' } }, db: {} }));
jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  limit: jest.fn(),
  query: jest.fn(),
  setDoc: jest.fn(),
  where: jest.fn(),
}));

const teamDoc = (id: string, data: object) => ({ id, data: () => data });

describe('getTeamsInRegion', () => {
  it('merges both region spellings, skips inactive or unnamed teams, and puts the best record first', async () => {
    (getDocs as jest.Mock)
      // where('regionId', ...)
      .mockResolvedValueOnce({
        docs: [teamDoc('team_203', { name: 'Comets', status: 'active', wins: 7, losses: 1 })],
      })
      // where('reigonId', ...)
      .mockResolvedValueOnce({
        docs: [
          teamDoc('team_201', { name: 'Harbor Hawks', status: 'active', wins: 7, loses: 2, ageRange: ' All ages ' }),
          teamDoc('team_202', { name: 'Blades', status: 'active', wins: 3, loses: 0 }),
          teamDoc('team_204', { name: 'Old Team', status: 'inactive', wins: 20, loses: 0 }),
          teamDoc('team_205', { status: 'active', wins: 30, loses: 0 }),
        ],
      });

    const teams = await getTeamsInRegion(1);

    expect(teams.map((team) => team.id)).toEqual(['team_203', 'team_201', 'team_202']);
    expect(teams[1]).toEqual({ id: 'team_201', name: 'Harbor Hawks', ageRange: 'All ages', regionId: 1, wins: 7, losses: 2 });
    expect(teams[0].ageRange).toBeUndefined();
  });
});

describe('requestToJoinTeam', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (auth as { currentUser: { uid: string } | null }).currentUser = { uid: 'player-1' };
    (doc as jest.Mock).mockImplementation((...args: unknown[]) => ({
      id: String(args[args.length - 1]),
    }));
  });

  it('creates an inactive UserToTeam join request when none exists', async () => {
    (getDocs as jest.Mock).mockResolvedValueOnce({ docs: [] });

    const request = await requestToJoinTeam('team_201');

    expect(setDoc).toHaveBeenCalledWith(
      { id: 'player-1_team_201' },
      { userId: 'player-1', teamId: 'team_201', status: 'inactive' },
    );
    expect(request).toEqual({
      id: 'player-1_team_201',
      userId: 'player-1',
      teamId: 'team_201',
      status: 'inactive',
    });
  });

  it('returns an existing join request without overwriting it', async () => {
    (getDocs as jest.Mock).mockResolvedValueOnce({
      docs: [
        {
          id: 'player-1_team_201',
          data: () => ({ userId: 'player-1', teamId: 'team_201', status: 'inactive' }),
        },
      ],
    });

    const request = await requestToJoinTeam('team_201');

    expect(setDoc).not.toHaveBeenCalled();
    expect(request).toEqual({
      id: 'player-1_team_201',
      userId: 'player-1',
      teamId: 'team_201',
      status: 'inactive',
    });
  });
});
