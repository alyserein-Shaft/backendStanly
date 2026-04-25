import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

export class PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Page number to retrieve.',
    default: DEFAULT_PAGE,
    minimum: 1,
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(1)
  page?: number = DEFAULT_PAGE;

  @ApiPropertyOptional({
    description: 'Maximum number of items per page.',
    default: DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
  })
  @IsOptional()
  @Transform(({ value }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number = DEFAULT_PAGE_SIZE;
}

export class PaginationMetaDto {
  @ApiProperty({ description: 'Current page number.' })
  page!: number;

  @ApiProperty({ description: 'Number of items requested per page.' })
  pageSize!: number;

  @ApiProperty({ description: 'Total number of items matching the query.' })
  totalItems!: number;

  @ApiProperty({ description: 'Total number of pages available.' })
  totalPages!: number;
}

export const PaginationDefaults = {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
};
