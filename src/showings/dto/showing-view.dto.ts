import { ApiProperty } from '@nestjs/swagger';
import { Showing } from '../entities/showing.entity';

/** A showing as clients read it: names instead of identifiers. */
export class ShowingView {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Dune: Part Two' })
  filmTitle: string;

  @ApiProperty({ example: 'Red hall' })
  hallName: string;

  @ApiProperty({ example: '2030-05-01T18:30:00.000Z' })
  startsAt: string;

  @ApiProperty({
    example: 12500,
    description: 'Price of one ticket in the smallest currency unit',
  })
  price: number;

  /** Expects a showing loaded together with its film and its hall. */
  static from(showing: Showing): ShowingView {
    return Object.assign(new ShowingView(), {
      id: showing.id,
      filmTitle: showing.film!.title,
      hallName: showing.hall!.name,
      startsAt: showing.startsAt.toISOString(),
      price: showing.price,
    });
  }
}
